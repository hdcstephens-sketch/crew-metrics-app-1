import AsyncStorage from '@react-native-async-storage/async-storage';
import { startTransition, useEffect, useReducer, useRef } from 'react';

import {
  decodePm5NotificationBytes,
  MONITORED_CHARACTERISTICS,
  PM5_NAME_PREFIX,
  PM5_NOTIFICATION_SAMPLE_RATE,
  hasPm5RowingService,
  ROWING_SAMPLE_RATE_UUID,
  ROWING_SERVICE_UUID,
} from '../pm5/protocol';
import type { BluetoothState, MonitorConnectionState, MonitorEntry, Pm5Metrics } from '../types/pm5';

const SAVED_DEVICES_KEY = 'pm5.saved-device-ids.web';

type WebBluetoothDevice = {
  addEventListener: (type: 'gattserverdisconnected', listener: () => void) => void;
  forget?: () => Promise<void>;
  gatt?: WebBluetoothGATTServer | null;
  id: string;
  name?: string | null;
  removeEventListener: (type: 'gattserverdisconnected', listener: () => void) => void;
};

type WebBluetoothGATTServer = {
  connect: () => Promise<WebBluetoothGATTServer>;
  connected: boolean;
  disconnect: () => void;
  getPrimaryService: (uuid: string) => Promise<WebBluetoothGATTService>;
};

type WebBluetoothGATTService = {
  getCharacteristic: (uuid: string) => Promise<WebBluetoothGATTCharacteristic>;
};

type WebBluetoothGATTCharacteristic = {
  addEventListener: (type: 'characteristicvaluechanged', listener: () => void) => void;
  removeEventListener: (type: 'characteristicvaluechanged', listener: () => void) => void;
  startNotifications: () => Promise<unknown>;
  stopNotifications: () => Promise<unknown>;
  value: DataView | null;
  writeValue?: (value: ArrayBuffer) => Promise<void>;
  writeValueWithResponse?: (value: ArrayBuffer) => Promise<void>;
  writeValueWithoutResponse?: (value: ArrayBuffer) => Promise<void>;
};

type WebBluetooth = {
  addEventListener?: (type: 'availabilitychanged', listener: () => void) => void;
  getAvailability?: () => Promise<boolean>;
  getDevices?: () => Promise<WebBluetoothDevice[]>;
  removeEventListener?: (type: 'availabilitychanged', listener: () => void) => void;
  requestDevice: (options: {
    acceptAllDevices?: boolean;
    filters?: Array<{ namePrefix?: string; services?: string[] }>;
    optionalServices?: string[];
  }) => Promise<WebBluetoothDevice>;
};

type FleetState = {
  bluetoothState: BluetoothState;
  isScanning: boolean;
  monitors: Record<string, MonitorEntry>;
  notice: string;
  savedIds: string[];
};

type FleetAction =
  | {
      type: 'bluetoothStateChanged';
      bluetoothState: BluetoothState;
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
      type: 'forgetRequested';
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
  bluetoothState: isWebBluetoothSupported() ? 'unknown' : 'unsupported',
  isScanning: false,
  monitors: {},
  notice: isWebBluetoothSupported()
    ? 'Bluetooth loading'
    : 'Web Bluetooth unavailable',
  savedIds: [],
};

export function usePm5Fleet() {
  const [state, dispatch] = useReducer(reducer, initialState);
  const stateRef = useRef(state);
  const devicesRef = useRef(new Map<string, WebBluetoothDevice>());
  const disconnectCleanupRef = useRef(new Map<string, () => void>());
  const notificationCleanupRef = useRef(new Map<string, Array<() => void>>());
  const pendingConnectionsRef = useRef(new Set<string>());

  stateRef.current = state;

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

        void hydrateGrantedDevices(savedIds);
      })
      .catch(() => {
        if (cancelled) {
          return;
        }

        startTransition(() => {
          dispatch({
            type: 'noticeChanged',
            notice: 'Saved PM5 permissions could not be loaded. You can still pair monitors.',
          });
        });
      });

    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    let cancelled = false;
    const bluetooth = getBluetoothInterface();

    if (!bluetooth) {
      startTransition(() => {
        dispatch({
          type: 'bluetoothStateChanged',
          bluetoothState: 'unsupported',
        });
      });

      return;
    }

    void refreshBluetoothState();

    if (!bluetooth.addEventListener || !bluetooth.removeEventListener) {
      return;
    }

    const handleAvailabilityChanged = () => {
      if (cancelled) {
        return;
      }

      void refreshBluetoothState();
    };

    bluetooth.addEventListener('availabilitychanged', handleAvailabilityChanged);

    return () => {
      cancelled = true;
      bluetooth.removeEventListener?.('availabilitychanged', handleAvailabilityChanged);
    };
  }, []);

  useEffect(() => {
    return () => {
      for (const id of Array.from(devicesRef.current.keys())) {
        cleanupDeviceListeners(id, notificationCleanupRef.current, disconnectCleanupRef.current);

        const device = devicesRef.current.get(id);

        if (device?.gatt?.connected) {
          device.gatt.disconnect();
        }
      }
    };
  }, []);

  async function startScan() {
    const bluetooth = getBluetoothInterface();

    if (!bluetooth) {
      startTransition(() => {
        dispatch({
          type: 'noticeChanged',
          notice: 'Web Bluetooth is unavailable. Open the Mac launcher in Chrome and try again.',
        });
      });

      return;
    }

    startTransition(() => {
      dispatch({
        type: 'scanStarted',
      });
    });

    try {
      const device = (await bluetooth.requestDevice({
        filters: [{ namePrefix: PM5_NAME_PREFIX }, { services: [ROWING_SERVICE_UUID] }],
        optionalServices: [ROWING_SERVICE_UUID],
      })) as WebBluetoothDevice;

      devicesRef.current.set(device.id, device);
      registerDisconnectListener(device);

      startTransition(() => {
        dispatch({
          type: 'deviceDiscovered',
          monitor: buildMonitorEntry(device, stateRef.current.savedIds),
        });
        dispatch({
          type: 'noticeChanged',
          notice: `${buildMonitorName(device)} ready`,
        });
      });

      await hydrateGrantedDevices(stateRef.current.savedIds);
    } catch (error) {
      const message = describeWebBluetoothError(error);

      startTransition(() => {
        dispatch({
          type: 'noticeChanged',
          notice:
            message === 'Bluetooth chooser closed.'
              ? 'Bluetooth chooser closed. Pick a PM5 when you are ready.'
              : `Could not add PM5: ${message}`,
        });
      });
    } finally {
      startTransition(() => {
        dispatch({
          type: 'scanStopped',
        });
      });
    }
  }

  async function stopScan() {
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

    const device = await getKnownDevice(id);

    if (!device) {
      startTransition(() => {
        dispatch({
          type: 'connectionFailed',
          id,
          message: 'This PM5 is not authorized in the browser yet. Pair it again first.',
        });
      });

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
      registerDisconnectListener(device);
      const nextSavedIds = stateRef.current.savedIds.includes(id)
        ? stateRef.current.savedIds
        : [...stateRef.current.savedIds, id];
      const { unavailableCharacteristicCount } = await establishLiveSession(device);
      await rememberDevice(id);

      startTransition(() => {
        dispatch({
          type: 'connected',
          monitor: {
            ...buildMonitorEntry(device, nextSavedIds),
            connectionState: 'connected',
            isSaved: true,
          },
        });
        if (unavailableCharacteristicCount > 0) {
          dispatch({
            type: 'noticeChanged',
            notice: buildPartialConnectionNotice(
              buildMonitorName(device),
              unavailableCharacteristicCount,
            ),
          });
        }
      });
    } catch (error) {
      cleanupDeviceListeners(id, notificationCleanupRef.current, disconnectCleanupRef.current);

      if (device.gatt?.connected) {
        device.gatt.disconnect();
      }

      startTransition(() => {
        dispatch({
          type: 'connectionFailed',
          id,
          message: describeWebBluetoothError(error),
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

    cleanupDeviceListeners(id, notificationCleanupRef.current, disconnectCleanupRef.current);

    const device = devicesRef.current.get(id);

    if (device?.gatt?.connected) {
      device.gatt.disconnect();
    }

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
          monitor.connectionState === 'connected' ||
          monitor.connectionState === 'disconnecting',
      )
      .map((monitor) => monitor.id);

    for (const id of connectedIds) {
      await disconnectMonitor(id);
    }
  }

  async function forgetMonitor(id: string) {
    await disconnectMonitor(id).catch(() => undefined);

    const device = devicesRef.current.get(id);

    if (device?.forget) {
      await device.forget().catch(() => undefined);
    }

    devicesRef.current.delete(id);

    const nextSavedIds = stateRef.current.savedIds.filter((savedId) => savedId !== id);
    await AsyncStorage.setItem(SAVED_DEVICES_KEY, JSON.stringify(nextSavedIds));

    startTransition(() => {
      dispatch({
        type: 'savedIdsChanged',
        savedIds: nextSavedIds,
      });
      dispatch({
        type: 'forgetRequested',
        id,
      });
    });
  }

  const monitors = Object.values(state.monitors).sort(sortMonitors);
  const connectedCount = monitors.filter((monitor) => monitor.connectionState === 'connected').length;
  const savedCount = state.savedIds.length;
  const supportsLiveBluetooth = state.bluetoothState !== 'unsupported';

  return {
    bluetoothState: state.bluetoothState,
    connectedCount,
    connectMonitor,
    connectVisible,
    disconnectAll,
    disconnectMonitor,
    forgetMonitor,
    isBluetoothReady: state.bluetoothState === 'poweredOn',
    isDemoMode: false,
    isScanning: state.isScanning,
    monitors,
    notice: state.notice,
    savedCount,
    startScan,
    stopScan,
    supportsLiveBluetooth,
  };

  async function hydrateGrantedDevices(savedIds = stateRef.current.savedIds) {
    const bluetooth = getBluetoothInterface();

    if (!bluetooth?.getDevices) {
      return;
    }

    try {
      const devices = await bluetooth.getDevices();

      for (const device of devices) {
        if (!savedIds.includes(device.id) && !isPm5Advertisement(device)) {
          continue;
        }

        devicesRef.current.set(device.id, device);
        registerDisconnectListener(device);

        startTransition(() => {
          dispatch({
            type: 'deviceDiscovered',
            monitor: buildMonitorEntry(device, savedIds),
          });
        });
      }
    } catch {
      // Ignore hydration failures and keep the manual picker available.
    }
  }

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

  async function refreshBluetoothState() {
    const bluetooth = getBluetoothInterface();

    if (!bluetooth) {
      startTransition(() => {
        dispatch({
          type: 'bluetoothStateChanged',
          bluetoothState: 'unsupported',
        });
      });

      return;
    }

    let bluetoothState: BluetoothState = 'unknown';

    try {
      if (bluetooth.getAvailability) {
        bluetoothState = (await bluetooth.getAvailability()) ? 'poweredOn' : 'poweredOff';
      }
    } catch {
      bluetoothState = 'unknown';
    }

    startTransition(() => {
      dispatch({
        type: 'bluetoothStateChanged',
        bluetoothState,
      });
    });
  }

  function registerDisconnectListener(device: WebBluetoothDevice) {
    disconnectCleanupRef.current.get(device.id)?.();

    const disconnectHandler = () => {
      cleanupDeviceListeners(
        device.id,
        notificationCleanupRef.current,
        disconnectCleanupRef.current,
      );

      startTransition(() => {
        dispatch({
          type: 'disconnected',
          id: device.id,
        });
      });
    };

    device.addEventListener('gattserverdisconnected', disconnectHandler);

    disconnectCleanupRef.current.set(device.id, () => {
      device.removeEventListener('gattserverdisconnected', disconnectHandler);
      disconnectCleanupRef.current.delete(device.id);
    });
  }

  async function getKnownDevice(id: string) {
    const existing = devicesRef.current.get(id);

    if (existing) {
      return existing;
    }

    const bluetooth = getBluetoothInterface();

    if (!bluetooth?.getDevices) {
      return null;
    }

    const devices = await bluetooth.getDevices();
    const isSavedDevice = stateRef.current.savedIds.includes(id);
    const matched =
      devices.find((device) => device.id === id && (isSavedDevice || isPm5Advertisement(device))) ??
      null;

    if (matched) {
      devicesRef.current.set(matched.id, matched);
    }

    return matched;
  }

  async function establishLiveSession(device: WebBluetoothDevice) {
    let lastError: unknown = null;

    for (let attempt = 0; attempt < 2; attempt += 1) {
      try {
        cleanupNotificationListeners(device.id, notificationCleanupRef.current);

        const server = await connectGattServer(device);
        const service = await server.getPrimaryService(ROWING_SERVICE_UUID);

        await writeSampleRate(service).catch(() => undefined);

        const { cleanups, unavailableCharacteristicCount } = await subscribeToPm5Metrics(
          service,
          ({ uuid, value }) => {
            const metrics = decodePm5NotificationBytes(
              uuid,
              new Uint8Array(value.buffer, value.byteOffset, value.byteLength),
            );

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
        );

        notificationCleanupRef.current.set(device.id, cleanups);

        return {
          unavailableCharacteristicCount,
        };
      } catch (error) {
        lastError = error;
        cleanupNotificationListeners(device.id, notificationCleanupRef.current);

        if (device.gatt?.connected) {
          device.gatt.disconnect();
        }

        if (attempt === 0) {
          continue;
        }

        throw lastError;
      }
    }

    throw lastError ?? new Error('Could not establish a PM5 live stream.');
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
        notice: 'Choose a Concept2 PM5 from the Bluetooth picker.',
      };
    case 'scanStopped':
      return {
        ...state,
        isScanning: false,
        notice:
          state.bluetoothState === 'poweredOn'
            ? 'Pair another PM5 or connect any listed monitor to start streaming.'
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
        notice: `Connecting to ${state.monitors[action.id]?.name ?? action.id}.`,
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
    case 'forgetRequested': {
      const nextMonitors = { ...state.monitors };
      delete nextMonitors[action.id];

      return {
        ...state,
        monitors: nextMonitors,
        notice: 'PM5 removed from the saved list.',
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

function getBluetoothInterface() {
  if (typeof navigator === 'undefined') {
    return null;
  }

  return (navigator as Navigator & { bluetooth?: WebBluetooth }).bluetooth ?? null;
}

function isWebBluetoothSupported() {
  return getBluetoothInterface() != null;
}

async function connectGattServer(device: WebBluetoothDevice) {
  if (!device.gatt) {
    throw new Error('Web Bluetooth GATT is unavailable in this browser.');
  }

  if (device.gatt.connected) {
    return device.gatt;
  }

  return device.gatt.connect();
}

async function writeSampleRate(service: WebBluetoothGATTService) {
  const characteristic = await service.getCharacteristic(ROWING_SAMPLE_RATE_UUID);
  const payload = Uint8Array.of(PM5_NOTIFICATION_SAMPLE_RATE);
  const bytes = payload.buffer.slice(payload.byteOffset, payload.byteOffset + payload.byteLength);
  const writable = characteristic as WebBluetoothGATTCharacteristic;

  if (writable.writeValueWithResponse) {
    await writable.writeValueWithResponse(bytes);
    return;
  }

  if (writable.writeValueWithoutResponse) {
    await writable.writeValueWithoutResponse(bytes);
    return;
  }

  if (writable.writeValue) {
    await writable.writeValue(bytes);
  }
}

function cleanupDeviceListeners(
  id: string,
  notificationCleanups: Map<string, Array<() => void>>,
  disconnectCleanups: Map<string, () => void>,
) {
  cleanupNotificationListeners(id, notificationCleanups);
  disconnectCleanups.get(id)?.();
}

function cleanupNotificationListeners(
  id: string,
  notificationCleanups: Map<string, Array<() => void>>,
) {
  const cleanups = notificationCleanups.get(id);

  if (!cleanups) {
    return;
  }

  for (const cleanup of cleanups) {
    cleanup();
  }

  notificationCleanups.delete(id);
}

function buildMonitorEntry(device: WebBluetoothDevice, savedIds: string[]): MonitorEntry {
  return {
    connectionState: device.gatt?.connected ? 'connected' : 'discovered',
    id: device.id,
    isSaved: savedIds.includes(device.id),
    lastSeenAt: Date.now(),
    metrics: {},
    name: buildMonitorName(device),
  };
}

function buildMonitorName(device: WebBluetoothDevice) {
  return device.name ?? `${PM5_NAME_PREFIX} ${device.id.slice(-4)}`;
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

function describeBluetoothNotice(bluetoothState: BluetoothState, isScanning: boolean) {
  if (isScanning) {
    return 'Bluetooth scan open';
  }

  switch (bluetoothState) {
    case 'poweredOn':
      return 'Bluetooth ready';
    case 'poweredOff':
      return 'Bluetooth off';
    case 'unsupported':
      return 'Web Bluetooth unavailable';
    case 'unauthorized':
      return 'Bluetooth blocked';
    case 'resetting':
      return 'Bluetooth is resetting.';
    case 'unknown':
    default:
      return 'Bluetooth loading';
  }
}

function isPm5Advertisement(device: WebBluetoothDevice) {
  return (
    (device.name ?? '').trim().toLowerCase().startsWith(PM5_NAME_PREFIX.toLowerCase()) ||
    hasPm5RowingService((device as { serviceUUIDs?: string[] }).serviceUUIDs)
  );
}

async function subscribeToPm5Metrics(
  service: WebBluetoothGATTService,
  onMetricValue: (payload: { uuid: string; value: DataView }) => void,
) {
  const cleanups: Array<() => void> = [];
  const errors: string[] = [];

  for (const { uuid } of MONITORED_CHARACTERISTICS) {
    try {
      const characteristic = await service.getCharacteristic(uuid);
      const notificationHandler = () => {
        const value = characteristic.value;

        if (!value) {
          return;
        }

        onMetricValue({
          uuid,
          value,
        });
      };

      characteristic.addEventListener('characteristicvaluechanged', notificationHandler);

      try {
        await characteristic.startNotifications();
      } catch (error) {
        characteristic.removeEventListener('characteristicvaluechanged', notificationHandler);
        throw error;
      }

      cleanups.push(() => {
        characteristic.removeEventListener('characteristicvaluechanged', notificationHandler);
        void characteristic.stopNotifications().catch(() => undefined);
      });
    } catch (error) {
      errors.push(describeWebBluetoothError(error));
    }
  }

  if (cleanups.length === 0) {
    throw new Error(
      errors[0] ?? 'Connected to the PM5 but could not start any live metric channels.',
    );
  }

  return {
    cleanups,
    unavailableCharacteristicCount: errors.length,
  };
}

function buildPartialConnectionNotice(name: string, unavailableCharacteristicCount: number) {
  const pluralizedChannel = unavailableCharacteristicCount === 1 ? 'channel' : 'channels';

  return `Connected to ${name}. ${unavailableCharacteristicCount} PM5 data ${pluralizedChannel} unavailable, but live metrics are active.`;
}

function describeWebBluetoothError(error: unknown) {
  if (!error) {
    return 'Unknown Bluetooth error';
  }

  if (typeof error === 'string') {
    return error;
  }

  if (error instanceof DOMException) {
    if (error.name === 'NotFoundError') {
      return 'Bluetooth chooser closed.';
    }

    if (error.name === 'NotSupportedError') {
      return 'This browser does not support the required Bluetooth features.';
    }

    if (error.name === 'SecurityError') {
      return 'Open the app through the local launcher in Chrome so Bluetooth is allowed.';
    }

    return error.message || error.name;
  }

  if (typeof error === 'object' && error && 'message' in error) {
    return String((error as { message: unknown }).message);
  }

  return 'Unknown Bluetooth error';
}
