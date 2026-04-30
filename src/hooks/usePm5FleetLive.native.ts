import AsyncStorage from '@react-native-async-storage/async-storage';
import { startTransition, useEffect, useReducer, useRef, useState } from 'react';
import { PermissionsAndroid, Platform } from 'react-native';
import {
  BleManager,
  type BleError,
  type Device,
  State,
  type Subscription,
} from 'react-native-ble-plx';

import {
  decodePm5Notification,
  MONITORED_CHARACTERISTICS,
  PM5_NAME_PREFIX,
  PM5_NOTIFICATION_SAMPLE_RATE,
  hasPm5RowingService,
  isPm5Name,
  ROWING_SAMPLE_RATE_UUID,
  ROWING_SERVICE_UUID,
} from '../pm5/protocol';
import type {
  BluetoothState,
  MonitorConnectionState,
  MonitorEntry,
  Pm5Metrics,
} from '../types/pm5';
import { encodeBytes } from '../utils/bytes';

const SAVED_DEVICES_KEY = 'pm5.saved-device-ids';

type FleetState = {
  bluetoothState: State | null;
  isScanning: boolean;
  monitors: Record<string, MonitorEntry>;
  notice: string;
  savedIds: string[];
};

type FleetAction =
  | {
      type: 'bluetoothStateChanged';
      bluetoothState: State;
    }
  | {
      type: 'connectRequested';
      id: string;
    }
  | {
      type: 'connected';
      monitor: MonitorEntry;
    }
  | {
      type: 'connectionFailed';
      id: string;
      message: string;
    }
  | {
      type: 'deviceDiscovered';
      monitor: MonitorEntry;
    }
  | {
      type: 'disconnected';
      id: string;
      message?: string;
    }
  | {
      type: 'disconnectRequested';
      id: string;
    }
  | {
      type: 'metricsReceived';
      id: string;
      metrics: Partial<Pm5Metrics>;
    }
  | {
      type: 'noticeChanged';
      notice: string;
    }
  | {
      type: 'savedIdsChanged';
      savedIds: string[];
    }
  | {
      type: 'scanStarted';
    }
  | {
      type: 'scanStopped';
    };

const initialState: FleetState = {
  bluetoothState: null,
  isScanning: false,
  monitors: {},
  notice: 'Bluetooth adapter state is loading.',
  savedIds: [],
};

export function usePm5Fleet() {
  const [manager] = useState(() => new BleManager());
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  const deviceSubscriptionsRef = useRef(new Map<string, Subscription[]>());
  const disconnectSubscriptionsRef = useRef(new Map<string, Subscription>());
  const pendingConnectionsRef = useRef(new Set<string>());

  stateRef.current = state;

  useEffect(() => {
    const bluetoothSubscription = manager.onStateChange(
      (bluetoothState) => {
        startTransition(() => {
          dispatch({
            type: 'bluetoothStateChanged',
            bluetoothState,
          });
        });
      },
      true,
    );

    return () => {
      bluetoothSubscription.remove();
    };
  }, [manager]);

  useEffect(() => {
    let cancelled = false;

    AsyncStorage.getItem(SAVED_DEVICES_KEY)
      .then((rawValue) => {
        if (cancelled) {
          return;
        }

        const savedIds = parseSavedIds(rawValue);

        startTransition(() => {
          dispatch({
            type: 'savedIdsChanged',
            savedIds,
          });
        });
      })
      .catch(() => {
        if (cancelled) {
          return;
        }

        startTransition(() => {
          dispatch({
            type: 'noticeChanged',
            notice: 'Saved PM5 list could not be loaded. Scanning still works.',
          });
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    return () => {
      void manager.stopDeviceScan().catch(() => undefined);
      cleanupAllSubscriptions(deviceSubscriptionsRef.current, disconnectSubscriptionsRef.current);
      manager.destroy();
    };
  }, [manager]);

  async function startScan() {
    const permissionsGranted = await ensureBluetoothPermissions();

    if (!permissionsGranted) {
      startTransition(() => {
        dispatch({
          type: 'noticeChanged',
          notice: 'Bluetooth permissions are required to scan for PM5 monitors.',
        });
      });

      return;
    }

    const bluetoothState = await manager.state();

    if (bluetoothState !== State.PoweredOn) {
      startTransition(() => {
        dispatch({
          type: 'noticeChanged',
          notice: 'Turn Bluetooth on before scanning for PM5 monitors.',
        });
      });

      return;
    }

    await manager.stopDeviceScan().catch(() => undefined);

    startTransition(() => {
      dispatch({
        type: 'scanStarted',
      });
    });

    await manager.startDeviceScan(null, { allowDuplicates: false }, (error, scannedDevice) => {
      if (error) {
        startTransition(() => {
          dispatch({
            type: 'noticeChanged',
            notice: `Scan failed: ${describeBleError(error)}`,
          });
          dispatch({
            type: 'scanStopped',
          });
        });

        return;
      }

      if (!scannedDevice || !isPm5Candidate(scannedDevice, stateRef.current.savedIds)) {
        return;
      }

      startTransition(() => {
        dispatch({
          type: 'deviceDiscovered',
          monitor: buildMonitorEntry(scannedDevice, stateRef.current.savedIds),
        });
      });
    });
  }

  async function stopScan() {
    await manager.stopDeviceScan().catch(() => undefined);

    startTransition(() => {
      dispatch({
        type: 'scanStopped',
      });
    });
  }

  async function connectMonitor(id: string) {
    if (pendingConnectionsRef.current.has(id)) {
      return;
    }

    pendingConnectionsRef.current.add(id);

    startTransition(() => {
      dispatch({
        type: 'connectRequested',
        id,
      });
    });

    try {
      if (stateRef.current.isScanning) {
        await manager.stopDeviceScan().catch(() => undefined);

        startTransition(() => {
          dispatch({
            type: 'scanStopped',
          });
        });
      }

      cleanupSubscriptionsForDevice(
        id,
        deviceSubscriptionsRef.current,
        disconnectSubscriptionsRef.current,
      );

      const discoveredDevice = await reconnectPm5Device(id);
      const nextSavedIds = stateRef.current.savedIds.includes(id)
        ? stateRef.current.savedIds
        : [...stateRef.current.savedIds, id];

      await discoveredDevice
        .writeCharacteristicWithResponseForService(
          ROWING_SERVICE_UUID,
          ROWING_SAMPLE_RATE_UUID,
          encodeBytes([PM5_NOTIFICATION_SAMPLE_RATE]),
        )
        .catch(() => undefined);

      cleanupSubscriptionsForDevice(
        id,
        deviceSubscriptionsRef.current,
        disconnectSubscriptionsRef.current,
      );

      const { notificationSubscriptions, unavailableCharacteristicCount } =
        subscribeToPm5Metrics(discoveredDevice);

      const disconnectSubscription = manager.onDeviceDisconnected(
        discoveredDevice.id,
        (error) => {
          cleanupSubscriptionsForDevice(
            discoveredDevice.id,
            deviceSubscriptionsRef.current,
            disconnectSubscriptionsRef.current,
          );

          startTransition(() => {
            dispatch({
              type: 'disconnected',
              id: discoveredDevice.id,
              message: error ? describeBleError(error) : undefined,
            });
          });
        },
      );

      deviceSubscriptionsRef.current.set(discoveredDevice.id, notificationSubscriptions);
      disconnectSubscriptionsRef.current.set(discoveredDevice.id, disconnectSubscription);

      await rememberDevice(discoveredDevice.id);

      startTransition(() => {
        dispatch({
          type: 'connected',
          monitor: {
            ...buildMonitorEntry(discoveredDevice, nextSavedIds),
            connectionState: 'connected',
            isSaved: true,
          },
        });
        if (unavailableCharacteristicCount > 0) {
          dispatch({
            type: 'noticeChanged',
            notice: buildPartialConnectionNotice(
              buildMonitorName(discoveredDevice),
              unavailableCharacteristicCount,
            ),
          });
        }
      });
    } catch (error) {
      cleanupSubscriptionsForDevice(
        id,
        deviceSubscriptionsRef.current,
        disconnectSubscriptionsRef.current,
      );
      await manager.cancelDeviceConnection(id).catch(() => undefined);

      startTransition(() => {
        dispatch({
          type: 'connectionFailed',
          id,
          message: describeBleError(error),
        });
      });
    } finally {
      pendingConnectionsRef.current.delete(id);
    }
  }

  async function disconnectMonitor(id: string) {
    startTransition(() => {
      dispatch({
        type: 'disconnectRequested',
        id,
      });
    });

    cleanupSubscriptionsForDevice(
      id,
      deviceSubscriptionsRef.current,
      disconnectSubscriptionsRef.current,
    );

    await manager.cancelDeviceConnection(id).catch(() => undefined);

    startTransition(() => {
      dispatch({
        type: 'disconnected',
        id,
      });
    });
  }

  async function connectVisible() {
    const candidates = Object.values(stateRef.current.monitors)
      .filter(
        (monitor) =>
          monitor.connectionState === 'discovered' ||
          monitor.connectionState === 'disconnected' ||
          monitor.connectionState === 'error',
      )
      .sort(sortMonitors);

    for (const monitor of candidates) {
      await connectMonitor(monitor.id);
    }
  }

  async function disconnectAll() {
    const connectedIds = Object.values(stateRef.current.monitors)
      .filter(
        (monitor) =>
          monitor.connectionState === 'connected' || monitor.connectionState === 'disconnecting',
      )
      .map((monitor) => monitor.id);

    for (const id of connectedIds) {
      await disconnectMonitor(id);
    }
  }

  async function forgetMonitor(id: string) {
    const nextSavedIds = stateRef.current.savedIds.filter((savedId) => savedId !== id);

    await AsyncStorage.setItem(SAVED_DEVICES_KEY, JSON.stringify(nextSavedIds));

    startTransition(() => {
      dispatch({
        type: 'savedIdsChanged',
        savedIds: nextSavedIds,
      });
    });
  }

  const monitors = Object.values(state.monitors).sort(sortMonitors);
  const connectedCount = monitors.filter((monitor) => monitor.connectionState === 'connected').length;
  const savedCount = state.savedIds.length;

  return {
    bluetoothState: mapBleState(state.bluetoothState),
    connectedCount,
    connectMonitor,
    connectVisible,
    disconnectAll,
    disconnectMonitor,
    forgetMonitor,
    isBluetoothReady: mapBleState(state.bluetoothState) === 'poweredOn',
    isDemoMode: false,
    isScanning: state.isScanning,
    monitors,
    notice: state.notice,
    savedCount,
    startScan,
    stopScan,
    supportsLiveBluetooth: true,
  };

  async function rememberDevice(id: string) {
    if (stateRef.current.savedIds.includes(id)) {
      return;
    }

    const nextSavedIds = [...stateRef.current.savedIds, id];

    await AsyncStorage.setItem(SAVED_DEVICES_KEY, JSON.stringify(nextSavedIds));

    startTransition(() => {
      dispatch({
        type: 'savedIdsChanged',
        savedIds: nextSavedIds,
      });
    });
  }

  async function reconnectPm5Device(id: string) {
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        await manager.cancelDeviceConnection(id).catch(() => undefined);

        const device = await manager.connectToDevice(id, { autoConnect: false });
        return await device.discoverAllServicesAndCharacteristics();
      } catch (error) {
        lastError = error;
        await manager.cancelDeviceConnection(id).catch(() => undefined);

        if (attempt === 0) {
          continue;
        }

        throw lastError;
      }
    }

    throw lastError ?? new Error('Could not establish a PM5 BLE connection.');
  }

  function subscribeToPm5Metrics(device: Device) {
    const notificationSubscriptions: Subscription[] = [];
    const errors: string[] = [];

    for (const { uuid } of MONITORED_CHARACTERISTICS) {
      try {
        const subscription = device.monitorCharacteristicForService(
          ROWING_SERVICE_UUID,
          uuid,
          (error, characteristic) => {
            if (error) {
              const message = describeBleError(error);

              if (isBenignBleCancellation(message)) {
                return;
              }

              startTransition(() => {
                dispatch({
                  type: 'noticeChanged',
                  notice: `${buildMonitorName(device)} reported a BLE issue: ${message}`,
                });
              });

              return;
            }

            if (!characteristic?.value) {
              return;
            }

            const metrics = decodePm5Notification(uuid, characteristic.value);

            if (!metrics) {
              return;
            }

            startTransition(() => {
              dispatch({
                type: 'metricsReceived',
                id: device.id,
                metrics,
              });
            });
          },
          `${device.id}:${uuid}`,
        );

        notificationSubscriptions.push(subscription);
      } catch (error) {
        errors.push(describeBleError(error));
      }
    }

    if (notificationSubscriptions.length === 0) {
      throw new Error(
        errors[0] ?? 'Connected to the PM5 but could not start any live metric channels.',
      );
    }

    return {
      notificationSubscriptions,
      unavailableCharacteristicCount: errors.length,
    };
  }

  async function ensureBluetoothPermissions() {
    if (Platform.OS !== 'android') {
      return true;
    }

    const androidVersion =
      typeof Platform.Version === 'string'
        ? Number.parseInt(Platform.Version, 10)
        : Platform.Version;

    const permissions =
      androidVersion >= 31
        ? [PermissionsAndroid.PERMISSIONS.BLUETOOTH_SCAN, PermissionsAndroid.PERMISSIONS.BLUETOOTH_CONNECT]
        : [PermissionsAndroid.PERMISSIONS.ACCESS_FINE_LOCATION];

    const results = await PermissionsAndroid.requestMultiple(permissions);

    return permissions.every(
      (permission) => results[permission] === PermissionsAndroid.RESULTS.GRANTED,
    );
  }
}

function reducer(state: FleetState, action: FleetAction): FleetState {
  switch (action.type) {
    case 'bluetoothStateChanged':
      return {
        ...state,
        bluetoothState: action.bluetoothState,
        notice: describeBluetoothNotice(action.bluetoothState, state.isScanning),
      };
    case 'scanStarted':
      return {
        ...state,
        isScanning: true,
        notice: 'Scanning for nearby Concept2 PM5 monitors.',
      };
    case 'scanStopped':
      return {
        ...state,
        isScanning: false,
        notice:
          state.bluetoothState === State.PoweredOn
            ? 'Scan stopped. Connect any PM5 you want to keep live.'
            : describeBluetoothNotice(state.bluetoothState, false),
      };
    case 'deviceDiscovered': {
      const existing = state.monitors[action.monitor.id];
      const connectionState =
        existing?.connectionState === 'connected' ||
        existing?.connectionState === 'connecting' ||
        existing?.connectionState === 'disconnecting'
          ? existing.connectionState
          : existing?.connectionState === 'error'
            ? 'error'
            : 'discovered';

      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.monitor.id]: {
            ...existing,
            ...action.monitor,
            connectionState,
            isSaved: state.savedIds.includes(action.monitor.id),
            metrics: existing?.metrics ?? action.monitor.metrics,
            lastError: existing?.lastError,
          },
        },
      };
    }
    case 'connectRequested':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.id]: {
            ...(state.monitors[action.id] ?? createPlaceholderMonitor(action.id, state.savedIds)),
            connectionState: 'connecting',
            lastError: undefined,
          },
        },
      };
    case 'connected':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.monitor.id]: {
            ...state.monitors[action.monitor.id],
            ...action.monitor,
            connectionState: 'connected',
            isSaved: true,
            lastError: undefined,
          },
        },
        notice: `Connected to ${action.monitor.name}.`,
      };
    case 'disconnectRequested':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.id]: {
            ...(state.monitors[action.id] ?? createPlaceholderMonitor(action.id, state.savedIds)),
            connectionState: 'disconnecting',
          },
        },
      };
    case 'disconnected':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.id]: {
            ...(state.monitors[action.id] ?? createPlaceholderMonitor(action.id, state.savedIds)),
            connectionState: 'disconnected',
            lastError: action.message,
          },
        },
        notice: action.message
          ? `PM5 disconnected: ${action.message}`
          : 'PM5 connection closed.',
      };
    case 'connectionFailed':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.id]: {
            ...(state.monitors[action.id] ?? createPlaceholderMonitor(action.id, state.savedIds)),
            connectionState: 'error',
            lastError: action.message,
          },
        },
        notice: `Connection failed: ${action.message}`,
      };
    case 'metricsReceived':
      return {
        ...state,
        monitors: {
          ...state.monitors,
          [action.id]: {
            ...(state.monitors[action.id] ?? createPlaceholderMonitor(action.id, state.savedIds)),
            connectionState: 'connected',
            metrics: {
              ...(state.monitors[action.id]?.metrics ?? {}),
              ...action.metrics,
              updatedAt: Date.now(),
            },
          },
        },
      };
    case 'savedIdsChanged': {
      const nextMonitors = Object.fromEntries(
        Object.entries(state.monitors).map(([id, monitor]) => [
          id,
          {
            ...monitor,
            isSaved: action.savedIds.includes(id),
          },
        ]),
      );

      return {
        ...state,
        savedIds: action.savedIds,
        monitors: nextMonitors,
      };
    }
    case 'noticeChanged':
      return {
        ...state,
        notice: action.notice,
      };
    default:
      return state;
  }
}

function buildMonitorEntry(device: Device, savedIds: string[]): MonitorEntry {
  return {
    connectionState: 'discovered',
    id: device.id,
    isSaved: savedIds.includes(device.id),
    lastSeenAt: Date.now(),
    metrics: {},
    name: buildMonitorName(device),
    rssi: device.rssi,
  };
}

function buildMonitorName(device: Device) {
  return device.name ?? device.localName ?? `${PM5_NAME_PREFIX} ${device.id.slice(-4)}`;
}

function createPlaceholderMonitor(id: string, savedIds: string[]): MonitorEntry {
  return {
    connectionState: 'disconnected',
    id,
    isSaved: savedIds.includes(id),
    metrics: {},
    name: `${PM5_NAME_PREFIX} ${id.slice(-4)}`,
  };
}

function parseSavedIds(rawValue: string | null) {
  if (!rawValue) {
    return [];
  }

  try {
    const parsed = JSON.parse(rawValue);

    if (!Array.isArray(parsed)) {
      return [];
    }

    return parsed.filter((value): value is string => typeof value === 'string');
  } catch {
    return [];
  }
}

function isPm5Candidate(device: Device, savedIds: string[]) {
  if (savedIds.includes(device.id)) {
    return true;
  }

  const name = `${device.name ?? ''} ${device.localName ?? ''}`.trim();

  if (isPm5Name(name)) {
    return true;
  }

  return hasPm5RowingService(device.serviceUUIDs);
}

function cleanupSubscriptionsForDevice(
  id: string,
  notificationSubscriptions: Map<string, Subscription[]>,
  disconnectSubscriptions: Map<string, Subscription>,
) {
  const monitorSubscriptions = notificationSubscriptions.get(id);

  if (monitorSubscriptions) {
    for (const subscription of monitorSubscriptions) {
      subscription.remove();
    }

    notificationSubscriptions.delete(id);
  }

  const disconnectSubscription = disconnectSubscriptions.get(id);

  if (disconnectSubscription) {
    disconnectSubscription.remove();
    disconnectSubscriptions.delete(id);
  }
}

function cleanupAllSubscriptions(
  notificationSubscriptions: Map<string, Subscription[]>,
  disconnectSubscriptions: Map<string, Subscription>,
) {
  for (const id of notificationSubscriptions.keys()) {
    cleanupSubscriptionsForDevice(id, notificationSubscriptions, disconnectSubscriptions);
  }

  for (const subscription of disconnectSubscriptions.values()) {
    subscription.remove();
  }

  disconnectSubscriptions.clear();
}

function sortMonitors(left: MonitorEntry, right: MonitorEntry) {
  const leftScore = getMonitorSortScore(left.connectionState);
  const rightScore = getMonitorSortScore(right.connectionState);

  if (leftScore !== rightScore) {
    return leftScore - rightScore;
  }

  if (left.isSaved !== right.isSaved) {
    return left.isSaved ? -1 : 1;
  }

  return (right.lastSeenAt ?? 0) - (left.lastSeenAt ?? 0);
}

function getMonitorSortScore(connectionState: MonitorConnectionState) {
  switch (connectionState) {
    case 'connected':
      return 0;
    case 'disconnecting':
      return 1;
    case 'connecting':
      return 2;
    case 'discovered':
      return 3;
    case 'error':
      return 4;
    case 'disconnected':
    default:
      return 5;
  }
}

function describeBluetoothNotice(bluetoothState: State | null, isScanning: boolean) {
  if (isScanning) {
    return 'Scanning for nearby Concept2 PM5 monitors.';
  }

  switch (bluetoothState) {
    case State.PoweredOn:
      return 'Bluetooth is ready. Scan to find PM5 monitors.';
    case State.PoweredOff:
      return 'Bluetooth is off. Turn it on to find PM5 monitors.';
    case State.Unauthorized:
      return 'Bluetooth access is blocked. Allow permissions and try again.';
    case State.Unsupported:
      return 'This device does not support Bluetooth Low Energy.';
    case State.Resetting:
      return 'Bluetooth is resetting.';
    case State.Unknown:
    case null:
    default:
      return 'Bluetooth adapter state is loading.';
  }
}

function buildPartialConnectionNotice(name: string, unavailableCharacteristicCount: number) {
  const pluralizedChannel = unavailableCharacteristicCount === 1 ? 'channel' : 'channels';

  return `Connected to ${name}. ${unavailableCharacteristicCount} PM5 data ${pluralizedChannel} unavailable, but live metrics are active.`;
}

function mapBleState(bluetoothState: State | null): BluetoothState {
  switch (bluetoothState) {
    case State.PoweredOn:
      return 'poweredOn';
    case State.PoweredOff:
      return 'poweredOff';
    case State.Unauthorized:
      return 'unauthorized';
    case State.Unsupported:
      return 'unsupported';
    case State.Resetting:
      return 'resetting';
    case State.Unknown:
    case null:
    default:
      return 'unknown';
  }
}

function describeBleError(error: unknown) {
  if (!error) {
    return 'Unknown BLE error';
  }

  if (typeof error === 'string') {
    return error;
  }

  if (typeof error === 'object' && error && 'message' in error) {
    const bleError = error as BleError;
    return bleError.reason ? `${bleError.message} (${bleError.reason})` : bleError.message;
  }

  return 'Unknown BLE error';
}

function isBenignBleCancellation(message: string) {
  return message.toLowerCase().includes('cancel');
}
