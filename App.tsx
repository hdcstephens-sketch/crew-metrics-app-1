import { useEffect, useMemo, useState } from 'react';
import { StatusBar } from 'expo-status-bar';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Platform,
  Pressable,
  SafeAreaView,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
  useWindowDimensions,
} from 'react-native';

import { TVDisplayShell, usePresentationRoute } from './src/features/display';
import {
  LaneAssignmentsPanel,
  useLaneAssignments,
  type LanePresentationMonitor,
} from './src/features/lanes';
import {
  TimedIntervalResultsPanel,
  useTimedIntervalResults,
} from './src/features/results';
import {
  CoachTargetsPanel,
  type CoachTargetEvaluation,
  type CoachTargetTone,
  useCoachTargets,
} from './src/features/targets';
import { usePm5Fleet } from './src/hooks/usePm5Fleet';
import {
  OPERATIONAL_STATE_LABELS,
  ROWING_STATE_LABELS,
  STROKE_STATE_LABELS,
  WORKOUT_STATE_LABELS,
  WORKOUT_TYPE_LABELS,
} from './src/pm5/protocol';
import type {
  BluetoothState,
  MonitorConnectionState,
  MonitorEntry,
  Pm5Metrics,
} from './src/types/pm5';
import {
  formatClock,
  formatDistance,
  formatHeartRate,
  formatPlainNumber,
  formatPace,
  formatPercent,
  formatRssi,
  formatTarget,
  formatTimestamp,
} from './src/utils/format';

const HEADING_FONT = Platform.select({
  ios: 'Avenir Next Condensed',
  android: 'sans-serif-condensed',
  default: undefined,
});

const DISPLAY_FONT = Platform.select({
  ios: 'Menlo',
  android: 'monospace',
  default: 'monospace',
});

const CREST_GREEN = '#D7DDE5';
const CREST_GREEN_DEEP = '#1B2128';
const CREST_CHARCOAL = '#14181D';
const CREST_CHARCOAL_DEEP = '#0D1014';
const CREST_IVORY = '#F5F7FA';
const CREST_PARCHMENT = '#C8CFD8';
const CREST_SMOKE = '#8E98A4';
const CREST_LINE = 'rgba(245, 247, 250, 0.10)';
const CREST_LINE_STRONG = 'rgba(245, 247, 250, 0.18)';
const CREST_SOFT_GREEN = 'rgba(215, 221, 229, 0.12)';
const CREST_SOFT_PARCHMENT = 'rgba(255, 255, 255, 0.06)';
const FINISH_HIGHLIGHT = '#67D78F';
const FINISH_HIGHLIGHT_SOFT = 'rgba(103, 215, 143, 0.14)';
const DEMO_PM5_ID_PREFIX = 'demo-pm5-500-';
const DEMO_SIMULATOR_ID_PREFIX = 'demo-sim-';
const STALE_SIGNAL_THRESHOLD_SECONDS = 8;
const DEFAULT_WIDGET_ORDER = [
  'pace',
  'rate',
] as const;

type DashboardView = 'wall' | 'board' | 'detail';
type ButtonTone = 'primary' | 'secondary' | 'ghost' | 'danger';
type SessionAccent = 'work' | 'rest' | 'neutral';
type SessionMode = 'open' | 'race_2k' | 'time_interval';
type PresentedMonitor = LanePresentationMonitor;
type MetricWidgetKey =
  | 'battery'
  | 'distance'
  | 'drag'
  | 'heart'
  | 'pace'
  | 'rate'
  | 'time'
  | 'watts';
type WallDensity = 'standard' | 'compact' | 'dense';

type ControlButtonProps = {
  disabled?: boolean;
  label: string;
  onPress: () => void;
  tone?: ButtonTone;
};

type ViewToggleProps = {
  active: boolean;
  disabled?: boolean;
  label: string;
  onPress: () => void;
};

type MetricTileProps = {
  accent?: 'cool' | 'warm' | 'neutral';
  featured?: boolean;
  label: string;
  value: string;
};

type WallWidgetTileProps = {
  widget: MetricWidget;
};

type SessionTemplate = {
  accent: SessionAccent;
  autoDetectedLabel?: string;
  leaderboardMetricLabel: string;
  leaderboardTitle: string;
  markerEditable: boolean;
  phaseLabel: string;
  phaseValue: string;
  summaryLabel: string;
  targetMeters: number;
  title: string;
};

type IntervalSessionConfig = {
  restSeconds: number;
  sets: number;
  targetMeters: number;
  workSeconds: number;
};

type DemoSimulatorConfig = {
  count: number;
  intervalConfig: IntervalSessionConfig;
  mode: SessionMode;
  startedAtMs: number;
  targetMeters: number;
};

type SessionPreset = {
  label: string;
  mode: SessionMode;
  restSeconds?: number;
  sets?: number;
  targetMeters: number;
  workSeconds?: number;
};

type SessionSnapshot = SessionTemplate & {
  countdownLabel: string;
  countdownValue: string;
  detail: string;
};

type DetectedPm5Workout = SessionTemplate & {
  signature: string;
};

type LeaderboardEntry = {
  currentDistanceMeters?: number;
  currentPaceSecondsPer500m?: number;
  id: string;
  name: string;
  projectedTimeSeconds?: number;
  rank: number;
};

type MetricWidget = {
  accent: MetricTileProps['accent'];
  featured?: boolean;
  key: MetricWidgetKey;
  label: string;
  value: string;
};

type ErgLayoutSlot =
  | {
      ergNumber: string;
      key: string;
      kind: 'empty';
      label: string;
      monitor?: PresentedMonitor;
      slotNumber: number;
    }
  | {
      ergNumber: string;
      key: string;
      kind: 'monitor';
      label: string;
      monitor: PresentedMonitor;
      slotNumber: number;
    };

type PresentationStageProps = {
  dashboardView: DashboardView;
  distanceMarkerDraft: string;
  leaderboard: LeaderboardEntry[];
  layoutMonitors: PresentedMonitor[];
  monitors: PresentedMonitor[];
  onChangeDistanceMarkerDraft: (value: string) => void;
  onDisconnectMonitor: (monitorId: string) => void;
  onForgetMonitor: (monitorId: string) => void;
  onOpenRenameMonitor: (monitor: PresentedMonitor) => void;
  onResetClock: () => void;
  onResetStats: () => void;
  onSubmitDistanceMarker: () => void;
  onSwapMachinePress: (monitorId: string) => void;
  selectedSwapMonitorId: string | null;
  session: SessionSnapshot;
  sprintLeaderboard: LeaderboardEntry[];
  stageMainWidth: number;
  targetMeters: number;
  targetStatuses: Record<string, CoachTargetEvaluation>;
  tvRoute: boolean;
  wallCardWidth: number;
  wallColumns: number;
  wallDensity: WallDensity;
};

export default function App() {
  const { width } = useWindowDimensions();
  const [isPairMenuOpen, setPairMenuOpen] = useState(false);
  const [dashboardView, setDashboardView] = useState<DashboardView>('wall');
  const [distanceMarkerDraft, setDistanceMarkerDraft] = useState('2000');
  const [distanceMarkerMeters, setDistanceMarkerMeters] = useState(2000);
  const [intervalRestDraft, setIntervalRestDraft] = useState('1:00');
  const [intervalRestSeconds, setIntervalRestSeconds] = useState(60);
  const [intervalSetsDraft, setIntervalSetsDraft] = useState('8');
  const [intervalSets, setIntervalSets] = useState(8);
  const [intervalWorkDraft, setIntervalWorkDraft] = useState('1:00');
  const [intervalWorkSeconds, setIntervalWorkSeconds] = useState(60);
  const [renameAthleteDraft, setRenameAthleteDraft] = useState('');
  const [renameErgNumberDraft, setRenameErgNumberDraft] = useState('');
  const [renameTargetId, setRenameTargetId] = useState<string | null>(null);
  const [selectedSwapMonitorId, setSelectedSwapMonitorId] = useState<string | null>(null);
  const [sessionMode, setSessionMode] = useState<SessionMode>('open');
  const [sessionAnchorMs, setSessionAnchorMs] = useState(Date.now());
  const [statsResetBaselinesByMonitorId, setStatsResetBaselinesByMonitorId] = useState<
    Record<string, Pm5Metrics>
  >({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  const presentationRoute = usePresentationRoute({ defaultRoute: 'control' });
  const {
    bluetoothState,
    connectedCount: liveConnectedCount,
    disconnectAll: disconnectAllLiveMonitors,
    disconnectMonitor: disconnectLiveMonitor,
    connectMonitor: connectLiveMonitor,
    connectVisible,
    forgetMonitor: forgetLiveMonitor,
    isBluetoothReady,
    isScanning,
    monitors: liveMonitors,
    notice: liveNotice,
    savedCount,
    startScan,
    stopScan,
    supportsLiveBluetooth,
  } = usePm5Fleet();
  const [demo500Monitors, setDemo500Monitors] = useState<MonitorEntry[]>([]);
  const [demoSimulatorConfig, setDemoSimulatorConfig] = useState<DemoSimulatorConfig | null>(null);
  const demoSimulatorMonitors = useMemo(
    () => (demoSimulatorConfig ? buildDemoSimulatorMonitors(demoSimulatorConfig, nowMs) : []),
    [demoSimulatorConfig, nowMs],
  );
  const demoMonitors = useMemo(
    () => [...demo500Monitors, ...demoSimulatorMonitors],
    [demo500Monitors, demoSimulatorMonitors],
  );
  const demoMonitorIds = useMemo(
    () => new Set(demoMonitors.map((monitor) => monitor.id)),
    [demoMonitors],
  );
  const monitors = useMemo(() => [...liveMonitors, ...demoMonitors], [demoMonitors, liveMonitors]);
  const connectedCount =
    liveConnectedCount +
    demoMonitors.filter((monitor) => monitor.connectionState === 'connected').length;
  const hasDemo500Monitors = demo500Monitors.length > 0;
  const hasDemoSimulator = demoSimulatorConfig != null;

  const laneAssignments = useLaneAssignments(monitors);
  const rawPresentedMonitors = laneAssignments.lanes;
  const presentedMonitors = rawPresentedMonitors.map((monitor) => ({
    ...monitor,
    metrics: applyMetricsBaseline(monitor.metrics, statsResetBaselinesByMonitorId[monitor.id]),
  }));
  const rawConnectedMonitors = rawPresentedMonitors.filter(isDisplayConnected);
  const connectedMonitors = presentedMonitors.filter(isDisplayConnected);
  const pairableMonitors = presentedMonitors;
  const availableMonitors = pairableMonitors.filter((monitor) =>
    canConnectMonitor(monitor.connectionState),
  );
  const staleMonitorCount = connectedMonitors.filter((monitor) =>
    isMonitorSignalStale(monitor.metrics, nowMs),
  ).length;
  const notice = [
    liveNotice,
    hasDemo500Monitors ? 'Demo 500 PM5s loaded.' : null,
    hasDemoSimulator ? `Demo simulator running (${demoSimulatorConfig?.count} ergs).` : null,
    staleMonitorCount > 0
      ? `${staleMonitorCount} signal${staleMonitorCount === 1 ? '' : 's'} stale.`
      : null,
  ]
    .filter(Boolean)
    .join(' ');

  const coachTargets = useCoachTargets(presentedMonitors);
  const sessionElapsedSeconds = Math.floor((nowMs - sessionAnchorMs) / 1000);
  const configuredTimeInterval: IntervalSessionConfig = {
    restSeconds: intervalRestSeconds,
    sets: intervalSets,
    targetMeters: distanceMarkerMeters,
    workSeconds: intervalWorkSeconds,
  };
  const detectedPm5Workout =
    sessionMode === 'time_interval'
      ? detectConfiguredPm5Workout(connectedMonitors, configuredTimeInterval)
      : detectPm5Workout(connectedMonitors, distanceMarkerMeters);
  const sessionTemplate =
    detectedPm5Workout ??
    buildManualSessionTemplate(sessionMode, distanceMarkerMeters, configuredTimeInterval);
  const sessionSnapshot = buildSessionSnapshot(
    sessionTemplate,
    sessionElapsedSeconds,
    connectedMonitors.length,
  );
  const leaderboard = buildLeaderboard(connectedMonitors, sessionSnapshot.targetMeters);
  const sprintLeaderboard = buildLeaderboard(connectedMonitors, 500);
  const stageDistanceMarkerDraft = sessionSnapshot.markerEditable
    ? distanceMarkerDraft
    : String(sessionSnapshot.targetMeters);
  const renameTarget =
    (renameTargetId
      ? presentedMonitors.find((monitor) => monitor.id === renameTargetId)
      : null) ?? null;
  const resultsSessionExport = useMemo(
    () => ({
      sessionFileHint: buildSessionFileHint(sessionAnchorMs, sessionSnapshot.title),
      structureLabel: sessionSnapshot.phaseValue,
      summaryLabel: sessionSnapshot.summaryLabel,
      title: sessionSnapshot.title,
    }),
    [sessionAnchorMs, sessionSnapshot.phaseValue, sessionSnapshot.summaryLabel, sessionSnapshot.title],
  );
  const timedIntervalResults = useTimedIntervalResults(presentedMonitors, resultsSessionExport);

  function loadDemo500Pm5s() {
    setDemoSimulatorConfig(null);
    setDemo500Monitors(buildDemo500Pm5Monitors());
  }

  function clearDemoPm5s() {
    setDemo500Monitors([]);
    setDemoSimulatorConfig(null);
  }

  function startDemoSimulator(count: number) {
    const startedAtMs = Date.now();

    setDemo500Monitors([]);
    setSessionAnchorMs(startedAtMs);
    setDemoSimulatorConfig({
      count,
      intervalConfig: configuredTimeInterval,
      mode: sessionMode,
      startedAtMs,
      targetMeters: distanceMarkerMeters,
    });
  }

  function applySessionPreset(preset: SessionPreset) {
    clearDemoPm5s();
    setSessionMode(preset.mode);
    setDistanceMarkerMeters(preset.targetMeters);
    setDistanceMarkerDraft(String(preset.targetMeters));

    if (preset.mode === 'time_interval') {
      const nextWorkSeconds = preset.workSeconds ?? intervalWorkSeconds;
      const nextRestSeconds = preset.restSeconds ?? intervalRestSeconds;
      const nextSets = preset.sets ?? intervalSets;

      setIntervalWorkSeconds(nextWorkSeconds);
      setIntervalRestSeconds(nextRestSeconds);
      setIntervalSets(nextSets);
      setIntervalWorkDraft(formatSessionDurationInputValue(nextWorkSeconds));
      setIntervalRestDraft(formatSessionDurationInputValue(nextRestSeconds));
      setIntervalSetsDraft(String(nextSets));
    }

    setSessionAnchorMs(Date.now());
  }

  async function handleDisconnectMonitor(monitorId: string) {
    if (demoMonitorIds.has(monitorId)) {
      setDemo500Monitors((current) => current.filter((monitor) => monitor.id !== monitorId));
      if (monitorId.startsWith(DEMO_SIMULATOR_ID_PREFIX)) {
        setDemoSimulatorConfig(null);
      }
      return;
    }

    await disconnectLiveMonitor(monitorId);
  }

  async function handleForgetMonitor(monitorId: string) {
    if (demoMonitorIds.has(monitorId)) {
      setDemo500Monitors((current) => current.filter((monitor) => monitor.id !== monitorId));
      if (monitorId.startsWith(DEMO_SIMULATOR_ID_PREFIX)) {
        setDemoSimulatorConfig(null);
      }
      return;
    }

    await forgetLiveMonitor(monitorId);
  }

  async function handleDisconnectAll() {
    clearDemoPm5s();
    await disconnectAllLiveMonitors();
  }

  useEffect(() => {
    const interval = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);

    return () => {
      clearInterval(interval);
    };
  }, []);

  useEffect(() => {
    if (!presentationRoute.isTvRoute) {
      return;
    }

    if (isPairMenuOpen) {
      setPairMenuOpen(false);
    }

    void stopScan();
  }, [isPairMenuOpen, presentationRoute.isTvRoute, stopScan]);

  useEffect(() => {
    if (!presentationRoute.isTvRoute && !isPairMenuOpen) {
      return;
    }

    setRenameTargetId(null);
    setRenameAthleteDraft('');
    setRenameErgNumberDraft('');
  }, [isPairMenuOpen, presentationRoute.isTvRoute]);

  useEffect(() => {
    if (!isPairMenuOpen) {
      return;
    }

    setSelectedSwapMonitorId(null);
  }, [isPairMenuOpen]);

  useEffect(() => {
    if (!selectedSwapMonitorId) {
      return;
    }

    if (connectedMonitors.some((monitor) => monitor.id === selectedSwapMonitorId)) {
      return;
    }

    setSelectedSwapMonitorId(null);
  }, [connectedMonitors, selectedSwapMonitorId]);

  useEffect(() => {
    if (Platform.OS !== 'web' || typeof window === 'undefined') {
      return;
    }

    const localHosts = new Set(['localhost', '127.0.0.1', '::1']);

    if (!localHosts.has(window.location.hostname)) {
      return;
    }

    const tabId =
      globalThis.crypto?.randomUUID?.() ??
      `tab-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const payload = JSON.stringify({ tabId });

    const post = (path: string, keepalive = false) =>
      fetch(path, {
        body: payload,
        headers: {
          'Content-Type': 'application/json',
        },
        keepalive,
        method: 'POST',
      }).catch(() => undefined);

    void post('/__launcher/open');

    const heartbeat = window.setInterval(() => {
      void post('/__launcher/ping');
    }, 5000);

    const closeTab = () => {
      if (navigator.sendBeacon) {
        const body = new Blob([payload], { type: 'application/json' });
        navigator.sendBeacon('/__launcher/close', body);
        return;
      }

      void post('/__launcher/close', true);
    };

    window.addEventListener('beforeunload', closeTab);
    window.addEventListener('pagehide', closeTab);

    return () => {
      window.clearInterval(heartbeat);
      window.removeEventListener('beforeunload', closeTab);
      window.removeEventListener('pagehide', closeTab);
      closeTab();
    };
  }, []);

  const contentWidth = Math.max(360, width - (presentationRoute.isTvRoute ? 56 : 36));
  const wallDensity = getWallDensity(connectedMonitors.length);
  const stageMainWidth = contentWidth;
  const wallColumns = getWallColumns(stageMainWidth, connectedMonitors.length, wallDensity);
  const wallCardWidth = getWallCardWidth(stageMainWidth, wallColumns, wallDensity);
  const stage = (
    <PresentationStage
      dashboardView={dashboardView}
      distanceMarkerDraft={stageDistanceMarkerDraft}
      leaderboard={leaderboard}
      layoutMonitors={presentedMonitors}
      monitors={connectedMonitors}
      onChangeDistanceMarkerDraft={setDistanceMarkerDraft}
      onDisconnectMonitor={(monitorId) => {
        void handleDisconnectMonitor(monitorId);
      }}
      onForgetMonitor={(monitorId) => {
        void handleForgetMonitor(monitorId);
      }}
      onOpenRenameMonitor={(monitor) => {
        setSelectedSwapMonitorId(null);
        setRenameTargetId(monitor.id);
        setRenameAthleteDraft(monitor.athleteName);
        setRenameErgNumberDraft(monitor.ergNumber);
      }}
      onResetClock={() => {
        setSessionAnchorMs(Date.now());
      }}
      onResetStats={() => {
        setStatsResetBaselinesByMonitorId(
          Object.fromEntries(
            rawConnectedMonitors.map((monitor) => [monitor.id, captureMetricsBaseline(monitor.metrics)]),
          ),
        );
      }}
      onSubmitDistanceMarker={applyDistanceMarkerDraft}
      onSwapMachinePress={(monitorId) => {
        if (!selectedSwapMonitorId) {
          setSelectedSwapMonitorId(monitorId);
          return;
        }

        if (selectedSwapMonitorId === monitorId) {
          setSelectedSwapMonitorId(null);
          return;
        }

        laneAssignments.swapLanePositions(selectedSwapMonitorId, monitorId);
        setSelectedSwapMonitorId(null);
      }}
      selectedSwapMonitorId={selectedSwapMonitorId}
      session={sessionSnapshot}
      sprintLeaderboard={sprintLeaderboard}
      stageMainWidth={stageMainWidth}
      targetMeters={sessionSnapshot.targetMeters}
      targetStatuses={coachTargets.evaluationsByMonitorId}
      tvRoute={presentationRoute.isTvRoute}
      wallCardWidth={wallCardWidth}
      wallColumns={wallColumns}
      wallDensity={wallDensity}
    />
  );

  function applyDistanceMarkerDraft() {
    const parsedDistanceMarker = parseDistanceMarkerMeters(distanceMarkerDraft);

    if (parsedDistanceMarker == null) {
      setDistanceMarkerDraft(String(distanceMarkerMeters));
      return;
    }

    setDistanceMarkerMeters(parsedDistanceMarker);
    setDistanceMarkerDraft(String(parsedDistanceMarker));
  }

  function applyIntervalSettings() {
    const nextWorkSeconds = parseSessionDurationInputSeconds(intervalWorkDraft) ?? intervalWorkSeconds;
    const nextRestSeconds = parseSessionDurationInputSeconds(intervalRestDraft) ?? intervalRestSeconds;
    const nextSets = parseIntervalSetCount(intervalSetsDraft) ?? intervalSets;

    setIntervalWorkSeconds(nextWorkSeconds);
    setIntervalRestSeconds(nextRestSeconds);
    setIntervalSets(nextSets);
    setIntervalWorkDraft(formatSessionDurationInputValue(nextWorkSeconds));
    setIntervalRestDraft(formatSessionDurationInputValue(nextRestSeconds));
    setIntervalSetsDraft(String(nextSets));
  }

  function applyIntervalSessionSettings() {
    applyIntervalSettings();
    applyDistanceMarkerDraft();
  }

  function openPairMenu() {
    setPairMenuOpen(true);
    void startScan();
  }

  function closePairMenu() {
    setPairMenuOpen(false);
    void stopScan();
  }

  function openTvDisplay() {
    presentationRoute.goToTv();
  }

  function closeRenameModal() {
    setRenameTargetId(null);
    setRenameAthleteDraft('');
    setRenameErgNumberDraft('');
  }

  function saveRenameModal() {
    if (renameTargetId) {
      laneAssignments.setErgNumber(renameTargetId, renameErgNumberDraft);
      laneAssignments.renameLane(renameTargetId, renameAthleteDraft);
    }

    closeRenameModal();
  }

  const renameModal = renameTarget ? (
    <View style={styles.modalRoot}>
      <Pressable onPress={closeRenameModal} style={styles.modalBackdrop} />
      <View style={[styles.modalCard, styles.renameModalCard]}>
        <Text style={styles.modalEyebrow}>Edit Erg</Text>
        <Text style={styles.modalTitle}>{renameTarget.ergLabel}</Text>
        <Text style={styles.renameHint}>Erg Number</Text>
        <TextInput
          autoCapitalize="none"
          autoCorrect={false}
          autoFocus
          keyboardType="number-pad"
          onChangeText={setRenameErgNumberDraft}
          onSubmitEditing={saveRenameModal}
          placeholder={`${renameTarget.laneIndex}`}
          placeholderTextColor={CREST_SMOKE}
          style={[styles.renameInput, styles.renameInputCompact]}
          value={renameErgNumberDraft}
        />
        <Text style={styles.renameHint}>Athlete Name</Text>
        <TextInput
          autoCapitalize="words"
          autoCorrect={false}
          onChangeText={setRenameAthleteDraft}
          onSubmitEditing={saveRenameModal}
          placeholder={`Optional athlete for ${renameTarget.ergLabel}`}
          placeholderTextColor={CREST_SMOKE}
          style={styles.renameInput}
          value={renameAthleteDraft}
        />
        <View style={styles.modalControls}>
          <ControlButton label="Save" onPress={saveRenameModal} />
          <ControlButton
            label="Reset Erg #"
            onPress={() => setRenameErgNumberDraft('')}
            tone="secondary"
          />
          <ControlButton
            label="Clear Name"
            onPress={() => setRenameAthleteDraft('')}
            tone="secondary"
          />
          <ControlButton label="Cancel" onPress={closeRenameModal} tone="ghost" />
        </View>
      </View>
    </View>
  ) : null;

  if (presentationRoute.isTvRoute) {
    return (
      <LinearGradient
        colors={[CREST_CHARCOAL_DEEP, CREST_CHARCOAL]}
        style={styles.background}
      >
        <SafeAreaView style={styles.safeArea}>
          <StatusBar style="light" />
          <TVDisplayShell
            backLabel="Control Screen"
            footer={
              <View style={styles.tvFooterPills}>
                <InfoPill label={getDashboardTitle(dashboardView)} />
                <InfoPill label={sessionSnapshot.title} />
                <InfoPill label={`${connectedMonitors.length} ergs`} />
              </View>
            }
            onBack={presentationRoute.goToControl}
            title={sessionSnapshot.title}
            tone="neutral"
          >
            {stage}
          </TVDisplayShell>
          {renameModal}
        </SafeAreaView>
      </LinearGradient>
    );
  }

  return (
    <LinearGradient
      colors={[CREST_CHARCOAL_DEEP, CREST_CHARCOAL]}
      style={styles.background}
    >
      <SafeAreaView style={styles.safeArea}>
        <StatusBar style="light" />
        <ScrollView contentContainerStyle={styles.scrollContent}>
          <View style={styles.hero}>
            <Text style={styles.heroTitle}>PM5 Control</Text>

            <View style={styles.infoRow}>
              <InfoPill label="Live PM5" />
              {hasDemo500Monitors ? <InfoPill label="Demo 500 PM5s" /> : null}
              {hasDemoSimulator ? <InfoPill label={`Simulator ${demoSimulatorConfig?.count} Ergs`} /> : null}
              <InfoPill label={supportsLiveBluetooth ? 'Bluetooth Supported' : 'Bluetooth Unsupported'} />
              <InfoPill label={isBluetoothReady ? 'Signals Ready' : 'Adapter Off'} />
              <InfoPill
                label={laneAssignments.isReady ? 'Erg Order Saved' : 'Erg Order Loading'}
              />
              <InfoPill label={coachTargets.ready ? 'Targets Ready' : 'Targets Loading'} />
              <InfoPill label={detectedPm5Workout ? 'Session Auto-Follow' : 'Session Manual'} />
              {staleMonitorCount > 0 ? <InfoPill label={`${staleMonitorCount} Stale`} /> : null}
            </View>

            <View style={styles.summaryRow}>
              <SummaryTile label="Connected" value={`${connectedCount}`} />
              <SummaryTile label="Signals" value={`${pairableMonitors.length}`} />
              <SummaryTile label="Saved" value={`${savedCount}`} />
              <SummaryTile label="Session" value={sessionSnapshot.summaryLabel} />
            </View>

            <View style={styles.banner}>
              <View style={[styles.bannerDot, getBluetoothDotStyle(bluetoothState)]} />
              <Text style={styles.bannerText}>{notice}</Text>
            </View>
          </View>

          <View style={styles.controlPanel}>
            <ControlPanelBlock title="Route">
              <View style={styles.toggleRow}>
                <ControlButton label="Open TV Screen" onPress={openTvDisplay} />
              </View>
            </ControlPanelBlock>

            <ControlPanelBlock title="View">
              <View style={styles.toggleRow}>
                <ViewToggle
                  active={dashboardView === 'wall'}
                  label="TV Wall"
                  onPress={() => {
                    setDashboardView('wall');
                  }}
                />
                <ViewToggle
                  active={dashboardView === 'board'}
                  label="Board"
                  onPress={() => {
                    setDashboardView('board');
                  }}
                />
                <ViewToggle
                  active={dashboardView === 'detail'}
                  label="Detail"
                  onPress={() => {
                    setDashboardView('detail');
                  }}
                />
              </View>
            </ControlPanelBlock>

            <ControlPanelBlock title="Session">
              <View style={styles.toggleRow}>
                <ViewToggle
                  active={sessionMode === 'open'}
                  disabled={detectedPm5Workout != null}
                  label="Open"
                  onPress={() => {
                    setSessionMode('open');
                  }}
                />
                <ViewToggle
                  active={sessionMode === 'race_2k'}
                  disabled={detectedPm5Workout != null}
                  label="2K Race"
                  onPress={() => {
                    setSessionMode('race_2k');
                  }}
                />
                <ViewToggle
                  active={sessionMode === 'time_interval'}
                  disabled={detectedPm5Workout != null}
                  label="Intervals"
                  onPress={() => {
                    setSessionMode('time_interval');
                  }}
                />
                <Pressable
                  onPress={() => {
                    setSessionAnchorMs(Date.now());
                  }}
                  style={styles.resetChip}
                >
                  <Text style={styles.resetChipText}>Reset Clock</Text>
                </Pressable>
              </View>
              <View style={styles.toggleRow}>
                {SESSION_PRESETS.map((preset) => (
                  <ControlButton
                    key={preset.label}
                    label={preset.label}
                    onPress={() => {
                      applySessionPreset(preset);
                    }}
                    tone="ghost"
                  />
                ))}
              </View>
              {sessionMode === 'time_interval' ? (
                <View style={styles.sessionConfigCard}>
                  <Text style={styles.sessionConfigTitle}>PM5 Time Interval Match</Text>
                  <Text style={styles.sessionConfigCopy}>
                    Set the work, rest, sets, and projection distance. The presenter will switch to
                    PM5 auto-follow when a matching time-interval workout starts.
                  </Text>

                  <View style={styles.sessionConfigRow}>
                    <View style={[styles.sessionField, styles.sessionFieldCompact]}>
                      <Text style={styles.sessionFieldLabel}>On</Text>
                      <TextInput
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="numbers-and-punctuation"
                        onChangeText={setIntervalWorkDraft}
                        onSubmitEditing={applyIntervalSessionSettings}
                        placeholder="1:00"
                        placeholderTextColor={CREST_SMOKE}
                        style={styles.sessionInput}
                        value={intervalWorkDraft}
                      />
                    </View>

                    <View style={[styles.sessionField, styles.sessionFieldCompact]}>
                      <Text style={styles.sessionFieldLabel}>Off</Text>
                      <TextInput
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="numbers-and-punctuation"
                        onChangeText={setIntervalRestDraft}
                        onSubmitEditing={applyIntervalSessionSettings}
                        placeholder="1:00"
                        placeholderTextColor={CREST_SMOKE}
                        style={styles.sessionInput}
                        value={intervalRestDraft}
                      />
                    </View>

                    <View style={[styles.sessionField, styles.sessionFieldCompact]}>
                      <Text style={styles.sessionFieldLabel}>Sets</Text>
                      <TextInput
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="number-pad"
                        onChangeText={setIntervalSetsDraft}
                        onSubmitEditing={applyIntervalSessionSettings}
                        placeholder="8"
                        placeholderTextColor={CREST_SMOKE}
                        style={styles.sessionInput}
                        value={intervalSetsDraft}
                      />
                    </View>

                    <View style={[styles.sessionField, styles.sessionFieldWide]}>
                      <Text style={styles.sessionFieldLabel}>Proj Dist</Text>
                      <TextInput
                        autoCapitalize="none"
                        autoCorrect={false}
                        keyboardType="numbers-and-punctuation"
                        onChangeText={setDistanceMarkerDraft}
                        onSubmitEditing={applyIntervalSessionSettings}
                        placeholder="2000 or 2k"
                        placeholderTextColor={CREST_SMOKE}
                        style={styles.sessionInput}
                        value={distanceMarkerDraft}
                      />
                    </View>
                  </View>

                  <View style={styles.toggleRow}>
                    <ControlButton label="Apply Interval" onPress={applyIntervalSessionSettings} />
                  </View>
                </View>
              ) : null}
              {detectedPm5Workout ? (
                <Text style={styles.panelHint}>{detectedPm5Workout.autoDetectedLabel}</Text>
              ) : null}
            </ControlPanelBlock>

            <ControlPanelBlock title="Signals">
              <View style={styles.toggleRow}>
                <ControlButton label="Pair PM5 Signals" onPress={openPairMenu} />
                <ControlButton
                  label={isScanning ? 'Stop Refresh' : 'Refresh Signals'}
                  onPress={() => {
                    if (isScanning) {
                      void stopScan();
                      return;
                    }

                    void startScan();
                  }}
                  tone="secondary"
                />
                <ControlButton
                  disabled={availableMonitors.length === 0}
                  label="Connect Visible"
                  onPress={() => {
                    void connectVisible();
                  }}
                  tone="ghost"
                />
                <ControlButton
                  disabled={connectedMonitors.length === 0}
                  label="Disconnect All"
                  onPress={() => {
                    void handleDisconnectAll();
                  }}
                  tone="danger"
                />
              </View>
            </ControlPanelBlock>

            <ControlPanelBlock title="Demo">
              <View style={styles.toggleRow}>
                <ControlButton label="Load 4 Fake 500 PM5s" onPress={loadDemo500Pm5s} tone="secondary" />
                <ControlButton
                  label="Start 4-Erg Simulator"
                  onPress={() => {
                    startDemoSimulator(4);
                  }}
                  tone="secondary"
                />
                <ControlButton
                  label="Start 8-Erg Simulator"
                  onPress={() => {
                    startDemoSimulator(8);
                  }}
                  tone="secondary"
                />
                <ControlButton
                  disabled={!hasDemo500Monitors && !hasDemoSimulator}
                  label="Clear Demo PM5s"
                  onPress={clearDemoPm5s}
                  tone="ghost"
                />
              </View>
              <Text style={styles.panelHint}>
                Load static 500m finishers or run a live 4-erg or 8-erg replay based on the
                current session setup.
              </Text>
            </ControlPanelBlock>

          </View>

          <View style={styles.section}>
            <SectionTitle title={getDashboardTitle(dashboardView)} />
            {stage}
          </View>

          <View style={styles.section}>
            <SectionTitle title="Setup" />
            <View style={styles.presenterGrid}>
              <View style={styles.presenterColumn}>
                <LaneAssignmentsPanel
                  lanes={presentedMonitors}
                  onClearAssignments={laneAssignments.clearAssignments}
                  onMoveLaneEarlier={laneAssignments.moveLaneEarlier}
                  onMoveLaneLater={laneAssignments.moveLaneLater}
                  onRenameLane={laneAssignments.renameLane}
                  onSetErgNumber={laneAssignments.setErgNumber}
                />
              </View>

              <View style={styles.presenterColumn}>
                <CoachTargetsPanel
                  evaluationsByMonitorId={coachTargets.evaluationsByMonitorId}
                  monitors={presentedMonitors}
                  onClearAllTargets={coachTargets.clearAllTargets}
                  onRemoveTarget={coachTargets.removeTarget}
                  onSeedTarget={coachTargets.seedTarget}
                  onSetTarget={coachTargets.setTarget}
                  targetsByMonitorId={coachTargets.targetsByMonitorId}
                />
              </View>
            </View>
          </View>

          <View style={styles.section}>
            <SectionTitle
              subtitle="Timed interval rounds and finished 500m pieces are captured from the PM5 stream and can be sent to Google Sheets."
              title="Results"
            />
            <TimedIntervalResultsPanel
              localFileName={timedIntervalResults.localFileName}
              localFileNamePlaceholder={resultsSessionExport.sessionFileHint ?? 'session-results'}
              maxRoundCount={timedIntervalResults.maxRoundCount}
              onClearResults={timedIntervalResults.clearResults}
              onOpenExportsFolder={() => {
                void timedIntervalResults.openExportsFolder();
              }}
              onSaveLocalFile={() => {
                void timedIntervalResults.saveResultsToLocalFile(resultsSessionExport);
              }}
              onSetLocalFileName={timedIntervalResults.setLocalFileName}
              onSetSheetWebhookUrl={timedIntervalResults.setSheetWebhookUrl}
              onSeedSampleResults={timedIntervalResults.seedSampleResults}
              onSyncResults={() => {
                void timedIntervalResults.syncResults(resultsSessionExport);
              }}
              ready={timedIntervalResults.ready}
              rows={timedIntervalResults.rows}
              sheetWebhookUrl={timedIntervalResults.sheetWebhookUrl}
              syncMessage={timedIntervalResults.syncMessage}
              syncState={timedIntervalResults.syncState}
            />
          </View>
        </ScrollView>

        {isPairMenuOpen ? (
          <View style={styles.modalRoot}>
            <Pressable onPress={closePairMenu} style={styles.modalBackdrop} />
            <View style={styles.modalCard}>
              <View style={styles.modalHeader}>
                <View style={styles.modalHeaderText}>
                  <Text style={styles.modalEyebrow}>Pair PM5 Signals</Text>
                  <Text style={styles.modalTitle}>All visible PM5 broadcasts</Text>
                </View>
                <Pressable onPress={closePairMenu} style={[styles.actionButton, styles.forgetButton]}>
                  <Text style={styles.actionButtonLightText}>Close</Text>
                </Pressable>
              </View>

              <View style={styles.modalControls}>
                <ControlButton
                  label={isScanning ? 'Stop Refresh' : 'Refresh Signals'}
                  onPress={() => {
                    if (isScanning) {
                      void stopScan();
                      return;
                    }

                    void startScan();
                  }}
                  tone="secondary"
                />
                <ControlButton
                  disabled={availableMonitors.length === 0}
                  label="Connect Visible"
                  onPress={() => {
                    void connectVisible();
                  }}
                  tone="ghost"
                />
              </View>

              <ScrollView contentContainerStyle={styles.modalList} showsVerticalScrollIndicator={false}>
                {pairableMonitors.map((monitor) => (
                  <PairSignalRow
                    key={monitor.id}
                    monitor={monitor}
                    onConnect={() => {
                      if (demoMonitorIds.has(monitor.id)) {
                        return;
                      }

                      void connectLiveMonitor(monitor.id);
                    }}
                    onDisconnect={() => {
                      void handleDisconnectMonitor(monitor.id);
                    }}
                    onForget={() => {
                      void handleForgetMonitor(monitor.id);
                    }}
                  />
                ))}
              </ScrollView>
            </View>
          </View>
        ) : null}
        {renameModal}
      </SafeAreaView>
    </LinearGradient>
  );
}

function PresentationStage({
  dashboardView,
  distanceMarkerDraft,
  leaderboard,
  layoutMonitors,
  monitors,
  onChangeDistanceMarkerDraft,
  onDisconnectMonitor,
  onForgetMonitor,
  onOpenRenameMonitor,
  onResetClock,
  onResetStats,
  onSubmitDistanceMarker,
  onSwapMachinePress,
  selectedSwapMonitorId,
  session,
  sprintLeaderboard,
  stageMainWidth,
  targetMeters,
  targetStatuses,
  tvRoute,
  wallCardWidth,
  wallColumns,
  wallDensity,
}: PresentationStageProps) {
  const renameEnabled = !tvRoute;
  const swapEnabled = !tvRoute;
  const selectedSwapMonitor =
    swapEnabled && selectedSwapMonitorId != null
      ? monitors.find((monitor) => monitor.id === selectedSwapMonitorId) ?? null
      : null;
  const mirroredWallSlots = buildMirroredRowLayout(
    buildErgLayoutSlots(layoutMonitors),
    wallColumns,
  );

  if ((dashboardView === 'wall' ? layoutMonitors.length : monitors.length) === 0) {
    return (
      <EmptyPanel
        body="Connect PM5 monitors to populate the board."
        title="No PM5 feeds connected"
      />
    );
  }

  const stageContent =
    dashboardView === 'wall' ? (
      <View style={styles.wallGrid}>
        {mirroredWallSlots.map((slot) =>
          slot.kind === 'monitor' ? (
            <WallMonitorCard
              key={slot.key}
              monitor={slot.monitor}
              onOpenRenameMonitor={onOpenRenameMonitor}
              onSwapMachinePress={onSwapMachinePress}
              renameEnabled={renameEnabled}
              selectedSwapMonitorId={selectedSwapMonitorId}
              status={targetStatuses[slot.monitor.id]}
              swapEnabled={swapEnabled}
              density={wallDensity}
              width={wallCardWidth}
            />
          ) : (
            <WallPlaceholderCard
              key={slot.key}
              athleteName={slot.monitor?.athleteName}
              density={wallDensity}
              ergNumber={slot.ergNumber}
              presentationName={slot.monitor?.presentationName}
              width={wallCardWidth}
            />
          ),
        )}
      </View>
    ) : dashboardView === 'board' ? (
      <BoardView
        monitors={monitors}
        onOpenRenameMonitor={onOpenRenameMonitor}
        onSwapMachinePress={onSwapMachinePress}
        renameEnabled={renameEnabled}
        selectedSwapMonitorId={selectedSwapMonitorId}
        swapEnabled={swapEnabled}
        targetMeters={targetMeters}
        targetStatuses={targetStatuses}
        stageMainWidth={stageMainWidth}
      />
    ) : (
      <View style={styles.detailList}>
        {monitors.map((monitor) => (
          <ConnectedMonitorCard
            key={monitor.id}
            monitor={monitor}
            onDisconnect={() => {
              onDisconnectMonitor(monitor.id);
            }}
            onForget={() => {
              onForgetMonitor(monitor.id);
            }}
            onOpenRenameMonitor={onOpenRenameMonitor}
            onSwapMachinePress={onSwapMachinePress}
            renameEnabled={renameEnabled}
            selectedSwapMonitorId={selectedSwapMonitorId}
            showActions={!tvRoute}
            status={targetStatuses[monitor.id]}
            swapEnabled={swapEnabled}
          />
        ))}
      </View>
    );

  if (dashboardView === 'detail') {
    return stageContent;
  }

  return <View style={styles.stageMain}>{stageContent}</View>;
}

function ConnectedMonitorCard({
  monitor,
  onDisconnect,
  onForget,
  onOpenRenameMonitor,
  onSwapMachinePress,
  renameEnabled,
  selectedSwapMonitorId,
  showActions,
  status,
  swapEnabled,
}: {
  monitor: PresentedMonitor;
  onDisconnect: () => void;
  onForget: () => void;
  onOpenRenameMonitor: (monitor: PresentedMonitor) => void;
  onSwapMachinePress: (monitorId: string) => void;
  renameEnabled: boolean;
  selectedSwapMonitorId: string | null;
  showActions: boolean;
  status?: CoachTargetEvaluation;
  swapEnabled: boolean;
}) {
  const { metrics } = monitor;
  const canRenameMonitor = renameEnabled;
  const canSwapMonitor = swapEnabled;
  const canShowActions = showActions;
  const primaryWidgets = buildPrimaryWidgets(metrics);
  const workoutFinished = hasFinishedPm5Workout(metrics);
  const staleSignalLabel = getSignalStaleLabel(metrics);
  const stateLine = [
    lookupLabel(OPERATIONAL_STATE_LABELS, metrics.operationalState),
    lookupLabel(WORKOUT_TYPE_LABELS, metrics.workoutType),
    lookupLabel(WORKOUT_STATE_LABELS, metrics.workoutState),
    lookupLabel(ROWING_STATE_LABELS, metrics.rowingState),
    lookupLabel(STROKE_STATE_LABELS, metrics.strokeState),
    staleSignalLabel,
  ]
    .filter(Boolean)
    .join('  •  ');

  return (
    <View
      style={[
        styles.detailCard,
        status ? getTargetSurfaceStyle(status.badgeTone) : null,
        selectedSwapMonitorId === monitor.id ? styles.detailCardSelected : null,
      ]}
    >
      <View style={styles.detailHeader}>
        <View style={styles.detailHeaderText}>
          <View style={styles.detailTitleRow}>
            <Pressable
              disabled={!canRenameMonitor}
              onPress={() => {
                onOpenRenameMonitor(monitor);
              }}
              style={canRenameMonitor ? styles.renamableTitle : null}
            >
              <Text style={styles.detailName}>{monitor.presentationName}</Text>
            </Pressable>
            {status && status.mode !== 'off' ? <TargetBadge evaluation={status} /> : null}
          </View>
          <Text style={styles.detailMeta}>
            {monitor.name}  •  {monitor.ergLabel}
            {metrics.screenNumber ? `  •  screen ${metrics.screenNumber}` : ''}
            {monitor.isSaved ? '  •  paired' : ''}
          </Text>
        </View>
        <View style={styles.detailHeaderActions}>
          <StatusChip state={monitor.connectionState} />
          {canRenameMonitor ? (
            <EditErgButton
              onPress={() => {
                onOpenRenameMonitor(monitor);
              }}
            />
          ) : null}
          {canSwapMonitor ? (
            <SwapMachineButton
              mode={getSwapButtonMode(selectedSwapMonitorId, monitor.id)}
              onPress={() => {
                onSwapMachinePress(monitor.id);
              }}
            />
          ) : null}
          {canShowActions ? (
            <Pressable onPress={onDisconnect} style={[styles.actionButton, styles.disconnectButton]}>
              <Text style={styles.actionButtonDarkText}>Disconnect</Text>
            </Pressable>
          ) : null}
        </View>
      </View>

      {status && status.mode !== 'off' ? (
        <Text style={styles.detailTargetCopy}>
          {status.targetLabel}: {status.targetValueLabel}  •  {status.deltaLabel}
        </Text>
      ) : null}
      {stateLine ? <Text style={styles.stateLine}>{stateLine}</Text> : null}

      <View style={styles.metricGrid}>
        {primaryWidgets.map((widget) => (
          <MetricTile
            key={widget.key}
            accent={widget.accent}
            featured={widget.featured}
            highlighted={workoutFinished && widget.key === 'pace'}
            label={widget.label}
            value={widget.value}
          />
        ))}
      </View>

      <View style={styles.secondaryMetricGrid}>
        <MetricStrip label="Target" value={formatTarget(metrics.workoutDurationValue, metrics.workoutDurationType)} />
        <MetricStrip
          highlighted={workoutFinished && metrics.averagePaceSecondsPer500m != null}
          label="Avg Split"
          value={formatPace(metrics.averagePaceSecondsPer500m)}
        />
        <MetricStrip label="Last Split" value={formatClock(metrics.lastSplitTimeSeconds)} />
        <MetricStrip label="Updated" value={formatTimestamp(metrics.updatedAt)} />
      </View>

      <View style={styles.detailFooter}>
        <Text style={styles.detailFooterText}>
          Interval count: {formatPlainNumber(metrics.intervalCount)}  •  Stroke count:{' '}
          {formatPlainNumber(metrics.strokeCount)}
        </Text>
        {canShowActions && monitor.isSaved ? (
          <Pressable onPress={onForget} style={[styles.actionButton, styles.forgetButton]}>
            <Text style={styles.actionButtonLightText}>Forget</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function WallMonitorCard({
  monitor,
  onOpenRenameMonitor,
  onSwapMachinePress,
  renameEnabled,
  selectedSwapMonitorId,
  status,
  swapEnabled,
  density,
  width,
}: {
  monitor: PresentedMonitor;
  onOpenRenameMonitor: (monitor: PresentedMonitor) => void;
  onSwapMachinePress: (monitorId: string) => void;
  renameEnabled: boolean;
  selectedSwapMonitorId: string | null;
  status?: CoachTargetEvaluation;
  swapEnabled: boolean;
  density: WallDensity;
  width: number;
}) {
  const { metrics } = monitor;
  const canRenameMonitor = renameEnabled;
  const canSwapMonitor = swapEnabled;
  const primaryWidgets = buildWallWidgets(metrics, density);
  const workoutFinished = hasFinishedPm5Workout(metrics);
  const isCompact = density !== 'standard';
  const isDense = density === 'dense';
  const staleSignalLabel = getSignalStaleLabel(metrics);

  return (
    <View
      style={[
        styles.wallCard,
        { width },
        isCompact ? styles.wallCardCompact : null,
        isDense ? styles.wallCardDense : null,
        status ? getTargetSurfaceStyle(status.badgeTone) : null,
        selectedSwapMonitorId === monitor.id ? styles.wallCardSelected : null,
      ]}
    >
      <View style={styles.wallCardHeader}>
        <View style={styles.wallCardHeaderText}>
          <Pressable
            disabled={!canRenameMonitor}
            onPress={() => {
              onOpenRenameMonitor(monitor);
            }}
            style={canRenameMonitor ? styles.renamableTitle : null}
          >
            <Text
              style={[
                styles.wallCardName,
                isCompact ? styles.wallCardNameCompact : null,
                isDense ? styles.wallCardNameDense : null,
              ]}
              numberOfLines={1}
            >
              {monitor.presentationName}
            </Text>
          </Pressable>
          <Text style={styles.wallCardMeta}>
            {metrics.screenNumber ? `Screen ${metrics.screenNumber}` : 'Screen --'}
            {!isDense && monitor.rssi != null ? `  •  ${formatRssi(monitor.rssi)}` : ''}
          </Text>
        </View>
        <View style={styles.wallCardHeaderCorner}>
          <StatusChip state={monitor.connectionState} />
          {canRenameMonitor ? (
            <EditErgButton
              onPress={() => {
                onOpenRenameMonitor(monitor);
              }}
            />
          ) : null}
          {canSwapMonitor ? (
            <SwapMachineButton
              mode={getSwapButtonMode(selectedSwapMonitorId, monitor.id)}
              onPress={() => {
                onSwapMachinePress(monitor.id);
              }}
            />
          ) : null}
        </View>
      </View>

      {status && status.mode !== 'off' ? (
        <View style={styles.wallTargetRow}>
          <TargetBadge evaluation={status} compact />
          <Text
            style={[styles.wallTargetCopy, isDense ? styles.wallTargetCopyDense : null]}
            numberOfLines={1}
          >
            {status.targetValueLabel}  •  {status.deltaLabel}
          </Text>
        </View>
      ) : null}
      {staleSignalLabel ? <Text style={styles.wallSignalStale}>{staleSignalLabel}</Text> : null}

      <View style={styles.wallWidgetGrid}>
        {primaryWidgets.map((widget) => (
          <WallWidgetTile
            density={density}
            highlighted={workoutFinished && widget.key === 'pace'}
            key={widget.key}
            widget={widget}
          />
        ))}
      </View>
    </View>
  );
}

function WallPlaceholderCard({
  athleteName,
  density,
  ergNumber,
  presentationName,
  width,
}: {
  athleteName?: string;
  density: WallDensity;
  ergNumber: string;
  presentationName?: string;
  width: number;
}) {
  const isCompact = density !== 'standard';
  const isDense = density === 'dense';
  const title = presentationName?.trim() || `Erg ${ergNumber}`;
  const meta = athleteName?.trim() ? athleteName : 'No PM5 connected';

  return (
    <View
      style={[
        styles.wallCard,
        styles.wallCardPlaceholder,
        { width },
        isCompact ? styles.wallCardCompact : null,
        isDense ? styles.wallCardDense : null,
      ]}
    >
      <View style={styles.wallCardHeader}>
        <View style={styles.wallCardHeaderText}>
          <Text
            style={[
              styles.wallCardName,
              isCompact ? styles.wallCardNameCompact : null,
              isDense ? styles.wallCardNameDense : null,
            ]}
            numberOfLines={1}
          >
            {title}
          </Text>
          <Text style={styles.wallCardMeta}>{meta}</Text>
        </View>
      </View>

      <View style={styles.wallPlaceholderBody}>
        <Text style={styles.wallPlaceholderLabel}>Waiting For PM5</Text>
        <Text style={styles.wallPlaceholderCopy}>This erg slot stays reserved in the row.</Text>
      </View>
    </View>
  );
}

function BoardView({
  monitors,
  onOpenRenameMonitor,
  onSwapMachinePress,
  renameEnabled,
  selectedSwapMonitorId,
  swapEnabled,
  targetMeters,
  targetStatuses,
  stageMainWidth,
}: {
  monitors: PresentedMonitor[];
  onOpenRenameMonitor: (monitor: PresentedMonitor) => void;
  onSwapMachinePress: (monitorId: string) => void;
  renameEnabled: boolean;
  selectedSwapMonitorId: string | null;
  swapEnabled: boolean;
  targetMeters: number;
  targetStatuses: Record<string, CoachTargetEvaluation>;
  stageMainWidth: number;
}) {
  if (monitors.length >= 12) {
    return (
      <DenseBoardView
        monitors={monitors}
        onOpenRenameMonitor={onOpenRenameMonitor}
        onSwapMachinePress={onSwapMachinePress}
        renameEnabled={renameEnabled}
        selectedSwapMonitorId={selectedSwapMonitorId}
        swapEnabled={swapEnabled}
        stageMainWidth={stageMainWidth}
        targetMeters={targetMeters}
        targetStatuses={targetStatuses}
      />
    );
  }

  return (
    <ScrollView horizontal showsHorizontalScrollIndicator={false}>
      <View style={styles.boardTable}>
        <View style={[styles.boardRow, styles.boardHeaderRow]}>
          <BoardCell label="ERG" wide />
          <BoardCell label="EDIT" />
          <BoardCell label="SWAP" />
          <BoardCell label="STATE" />
          <BoardCell label="500M" />
          <BoardCell label="SPM" />
        </View>
        {monitors.map((monitor) => {
          const targetStatus = targetStatuses[monitor.id];
          const canRenameMonitor = renameEnabled;
          const canSwapMonitor = swapEnabled;
          const staleSignalLabel = getSignalStaleLabel(monitor.metrics);

          return (
            <View
              key={monitor.id}
              style={[
                styles.boardRow,
                targetStatus ? getTargetBoardRowStyle(targetStatus.badgeTone) : null,
                selectedSwapMonitorId === monitor.id ? styles.boardRowSelected : null,
              ]}
            >
              <Pressable
                disabled={!canRenameMonitor}
                onPress={() => {
                  onOpenRenameMonitor(monitor);
                }}
                style={[
                  styles.boardCell,
                  styles.boardCellWide,
                  canRenameMonitor ? styles.renamableTitle : null,
                ]}
              >
                <Text style={styles.boardCellPrimary}>{monitor.presentationName}</Text>
                <Text style={styles.boardCellSecondary}>
                  {monitor.metrics.screenNumber
                    ? `Screen ${monitor.metrics.screenNumber}`
                    : monitor.name}
                </Text>
              </Pressable>
              <View style={styles.boardCell}>
                {canRenameMonitor ? (
                  <EditErgButton
                    onPress={() => {
                      onOpenRenameMonitor(monitor);
                    }}
                  />
                ) : null}
              </View>
              <View style={styles.boardCell}>
                {canSwapMonitor ? (
                  <SwapMachineButton
                    mode={getSwapButtonMode(selectedSwapMonitorId, monitor.id)}
                    onPress={() => {
                      onSwapMachinePress(monitor.id);
                    }}
                  />
                ) : null}
              </View>
              <BoardStatusCell staleLabel={staleSignalLabel} state={monitor.connectionState} />
              <BoardValueCell
                highlighted={hasFinishedPm5Workout(monitor.metrics)}
                primary={formatPace(getSplitSeconds(monitor.metrics))}
              />
              <BoardValueCell primary={formatPlainNumber(monitor.metrics.strokeRate, 'spm')} />
            </View>
          );
        })}
      </View>
    </ScrollView>
  );
}

function DenseBoardView({
  monitors,
  onOpenRenameMonitor,
  onSwapMachinePress,
  renameEnabled,
  selectedSwapMonitorId,
  swapEnabled,
  stageMainWidth,
  targetMeters,
  targetStatuses,
}: {
  monitors: PresentedMonitor[];
  onOpenRenameMonitor: (monitor: PresentedMonitor) => void;
  onSwapMachinePress: (monitorId: string) => void;
  renameEnabled: boolean;
  selectedSwapMonitorId: string | null;
  swapEnabled: boolean;
  stageMainWidth: number;
  targetMeters: number;
  targetStatuses: Record<string, CoachTargetEvaluation>;
}) {
  const gap = 10;
  const columns = getDenseBoardColumns(stageMainWidth);
  const cardWidth = Math.max(96, Math.floor((stageMainWidth - gap * (columns - 1)) / columns));
  const layoutMonitors = buildMirroredRowLayout(monitors, columns);

  return (
    <View style={[styles.denseBoardGrid, { gap }]}>
      {layoutMonitors.map((monitor) => {
        const targetStatus = targetStatuses[monitor.id];
        const canRenameMonitor = renameEnabled;
        const canSwapMonitor = swapEnabled;
        const staleSignalLabel = getSignalStaleLabel(monitor.metrics);

        return (
          <View
            key={monitor.id}
            style={[
              styles.denseBoardCard,
              { width: cardWidth },
              targetStatus ? getTargetBoardRowStyle(targetStatus.badgeTone) : null,
              selectedSwapMonitorId === monitor.id ? styles.denseBoardCardSelected : null,
            ]}
          >
            <View style={styles.denseBoardHeader}>
              <Pressable
                disabled={!canRenameMonitor}
                onPress={() => {
                  onOpenRenameMonitor(monitor);
                }}
                style={[styles.denseBoardTitleBlock, canRenameMonitor ? styles.renamableTitle : null]}
              >
                <Text style={styles.denseBoardName} numberOfLines={1}>
                  {monitor.presentationName}
                </Text>
                <Text style={styles.denseBoardMeta}>
                  {monitor.metrics.screenNumber
                    ? `Screen ${monitor.metrics.screenNumber}`
                    : monitor.name}
                  {monitor.rssi != null ? `  •  ${formatRssi(monitor.rssi)}` : ''}
                </Text>
              </Pressable>

              <View style={styles.denseBoardHeaderRight}>
                <StatusChip state={monitor.connectionState} />
                {targetStatus && targetStatus.mode !== 'off' ? (
                  <TargetBadge compact evaluation={targetStatus} />
                ) : null}
                {canRenameMonitor ? (
                  <EditErgButton
                    onPress={() => {
                      onOpenRenameMonitor(monitor);
                    }}
                  />
                ) : null}
                {canSwapMonitor ? (
                  <SwapMachineButton
                    mode={getSwapButtonMode(selectedSwapMonitorId, monitor.id)}
                    onPress={() => {
                      onSwapMachinePress(monitor.id);
                    }}
                  />
                ) : null}
              </View>
            </View>

            <View style={styles.denseBoardPrimaryRow}>
              <View
                style={[
                  styles.denseBoardPrimaryBlock,
                  hasFinishedPm5Workout(monitor.metrics) ? styles.denseBoardPrimaryBlockFinished : null,
                ]}
              >
                <Text style={styles.denseBoardPrimaryLabel}>500m Split</Text>
                <Text style={styles.denseBoardPrimaryValue}>{formatPace(getSplitSeconds(monitor.metrics))}</Text>
              </View>
              <View style={styles.denseBoardPrimaryBlock}>
                <Text style={styles.denseBoardPrimaryLabel}>SPM</Text>
                <Text style={styles.denseBoardPrimaryValue}>
                  {formatPlainNumber(monitor.metrics.strokeRate, 'spm')}
                </Text>
              </View>
            </View>

            {targetStatus && targetStatus.mode !== 'off' ? (
              <Text style={styles.denseBoardTargetCopy} numberOfLines={1}>
                {targetStatus.targetLabel}: {targetStatus.targetValueLabel}  •  {targetStatus.deltaLabel}
              </Text>
            ) : null}
            {staleSignalLabel ? <Text style={styles.denseBoardSignalStale}>{staleSignalLabel}</Text> : null}
          </View>
        );
      })}
    </View>
  );
}

function DenseMetricPill({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.denseMetricPill}>
      <Text style={styles.denseMetricLabel}>{label}</Text>
      <Text style={styles.denseMetricValue} numberOfLines={1}>
        {value}
      </Text>
    </View>
  );
}

function SessionSidebar({
  compact,
  distanceMarkerDraft,
  entries,
  onChangeDistanceMarkerDraft,
  onResetClock,
  onResetStats,
  onSubmitDistanceMarker,
  session,
}: {
  compact: boolean;
  distanceMarkerDraft: string;
  entries: LeaderboardEntry[];
  onChangeDistanceMarkerDraft: (value: string) => void;
  onResetClock: () => void;
  onResetStats: () => void;
  onSubmitDistanceMarker: () => void;
  session: SessionSnapshot;
}) {
  const leader = entries[0];

  return (
    <View style={[styles.sidebarCard, compact ? styles.sidebarCardCompact : null]}>
      <View style={styles.sidebarHeader}>
        <Text style={styles.sidebarEyebrow}>Session</Text>
        <View style={styles.sidebarHeaderActions}>
          <Pressable onPress={onResetStats} style={styles.sidebarResetButton}>
            <Text style={styles.sidebarResetText}>Reset Stats</Text>
          </Pressable>
          <Pressable onPress={onResetClock} style={styles.sidebarResetButton}>
            <Text style={styles.sidebarResetText}>Reset Clock</Text>
          </Pressable>
        </View>
      </View>

      <Text style={styles.sidebarTitle}>{session.title}</Text>
      <Text style={styles.sidebarDetail}>{session.detail}</Text>
      {session.autoDetectedLabel ? (
        <Text style={styles.sidebarAutoCopy}>{session.autoDetectedLabel}</Text>
      ) : null}

      <View style={styles.sidebarMarkerCard}>
        <Text style={styles.sidebarMarkerLabel}>Projection Target</Text>
        <View style={styles.sidebarMarkerRow}>
          <TextInput
            autoCapitalize="none"
            autoCorrect={false}
            editable={session.markerEditable}
            keyboardType="numbers-and-punctuation"
            onChangeText={onChangeDistanceMarkerDraft}
            onSubmitEditing={onSubmitDistanceMarker}
            placeholder="2000 or 2k"
            placeholderTextColor={CREST_SMOKE}
            returnKeyType="done"
            style={[
              styles.sidebarMarkerInput,
              !session.markerEditable ? styles.sidebarMarkerInputDisabled : null,
            ]}
            value={distanceMarkerDraft}
          />
          <Pressable
            disabled={!session.markerEditable}
            onPress={onSubmitDistanceMarker}
            style={[
              styles.sidebarMarkerButton,
              !session.markerEditable ? styles.sidebarMarkerButtonDisabled : null,
            ]}
          >
            <Text style={styles.sidebarMarkerButtonText}>
              {session.markerEditable ? 'Set' : 'Auto'}
            </Text>
          </Pressable>
        </View>
      </View>

      <View
        style={[
          styles.phaseCard,
          session.accent === 'work'
            ? styles.phaseCardWork
            : session.accent === 'rest'
              ? styles.phaseCardRest
              : styles.phaseCardNeutral,
        ]}
      >
        <View style={styles.phaseRow}>
          <View>
            <Text style={styles.phaseLabel}>{session.phaseLabel}</Text>
            <Text style={styles.phaseValue}>{session.phaseValue}</Text>
          </View>
          <View style={styles.phaseClockBlock}>
            <Text style={styles.phaseLabel}>{session.countdownLabel}</Text>
            <Text style={styles.phaseClock}>{session.countdownValue}</Text>
          </View>
        </View>
      </View>

      <View style={styles.leaderCard}>
        <Text style={styles.leaderCardTitle}>{session.leaderboardTitle}</Text>
        {leader ? (
          <>
            <Text style={styles.leaderCardName}>1. {leader.name}</Text>
            <Text style={styles.leaderCardMetric}>
              {session.leaderboardMetricLabel}: {formatProjectedSeconds(leader.projectedTimeSeconds)}
            </Text>
            <Text style={styles.leaderCardSubline}>
              Split {formatPace(leader.currentPaceSecondsPer500m)}  •  {formatDistance(leader.currentDistanceMeters)}
            </Text>
          </>
        ) : (
          <Text style={styles.leaderCardSubline}>Connect monitors to populate the leaderboard.</Text>
        )}
      </View>

      <View style={styles.leaderboardList}>
        {entries.map((entry) => (
          <View key={entry.id} style={styles.leaderboardRow}>
            <Text style={styles.leaderboardRank}>{entry.rank}</Text>
            <View style={styles.leaderboardTextBlock}>
              <Text style={styles.leaderboardName} numberOfLines={1}>
                {entry.name}
              </Text>
              <Text style={styles.leaderboardSubline}>
                {formatPace(entry.currentPaceSecondsPer500m)}  •  {formatDistance(entry.currentDistanceMeters)}
              </Text>
            </View>
            <Text style={styles.leaderboardMetric}>{formatProjectedSeconds(entry.projectedTimeSeconds)}</Text>
          </View>
        ))}
      </View>
    </View>
  );
}

function CompactLeaderboardCard({
  entries,
  metricLabel,
  title,
}: {
  entries: LeaderboardEntry[];
  metricLabel: string;
  title: string;
}) {
  const visibleEntries = entries.slice(0, 4);

  return (
    <View style={styles.sidebarCard}>
      <Text style={styles.sidebarEyebrow}>TV Sprint</Text>
      <Text style={styles.compactLeaderboardTitle}>{title}</Text>
      {visibleEntries.length === 0 ? (
        <Text style={styles.leaderCardSubline}>Connect monitors to populate the leaderboard.</Text>
      ) : (
        <View style={styles.compactLeaderboardList}>
          {visibleEntries.map((entry) => (
            <View key={entry.id} style={styles.leaderboardRow}>
              <Text style={styles.leaderboardRank}>{entry.rank}</Text>
              <View style={styles.leaderboardTextBlock}>
                <Text style={styles.leaderboardName} numberOfLines={1}>
                  {entry.name}
                </Text>
                <Text style={styles.leaderboardSubline}>
                  {formatPace(entry.currentPaceSecondsPer500m)}  •  {formatDistance(entry.currentDistanceMeters)}
                </Text>
              </View>
              <Text style={styles.leaderboardMetric}>
                {metricLabel}: {formatProjectedSeconds(entry.projectedTimeSeconds)}
              </Text>
            </View>
          ))}
        </View>
      )}
    </View>
  );
}

function PairSignalRow({
  monitor,
  onConnect,
  onDisconnect,
  onForget,
}: {
  monitor: PresentedMonitor;
  onConnect: () => void;
  onDisconnect: () => void;
  onForget: () => void;
}) {
  const connectable = canConnectMonitor(monitor.connectionState);
  const connected =
    monitor.connectionState === 'connected' || monitor.connectionState === 'disconnecting';
  const primaryLabel = connected
    ? monitor.connectionState === 'disconnecting'
      ? 'Stopping'
      : 'Disconnect'
    : monitor.connectionState === 'connecting'
      ? 'Connecting'
      : 'Connect';
  const primaryDisabled =
    monitor.connectionState === 'connecting' || (!connected && !connectable);

  return (
    <View style={styles.availableRow}>
      <View style={styles.availableInfo}>
        <View style={styles.availableTitleRow}>
          <Text style={styles.availableName}>{monitor.presentationName}</Text>
          <StatusChip state={monitor.connectionState} />
        </View>
        <Text style={styles.availableMeta}>
          {monitor.name}  •  {monitor.ergLabel}
          {monitor.rssi != null ? `  •  ${formatRssi(monitor.rssi)}` : ''}
          {monitor.metrics.screenNumber ? `  •  screen ${monitor.metrics.screenNumber}` : ''}
        </Text>
        <Text style={styles.availableHint}>
          {connected ? 'Live' : 'Ready'}
        </Text>
      </View>

      <View style={styles.availableActions}>
        <Pressable
          disabled={primaryDisabled}
          onPress={connected ? onDisconnect : onConnect}
          style={[
            styles.actionButton,
            connected ? styles.disconnectButton : styles.connectButton,
            primaryDisabled ? styles.actionButtonDisabled : null,
          ]}
        >
          <Text style={styles.actionButtonDarkText}>{primaryLabel}</Text>
        </Pressable>
        {monitor.isSaved ? (
          <Pressable onPress={onForget} style={[styles.actionButton, styles.forgetButton]}>
            <Text style={styles.actionButtonLightText}>Forget</Text>
          </Pressable>
        ) : null}
      </View>
    </View>
  );
}

function ControlPanelBlock({
  children,
  title,
}: {
  children: React.ReactNode;
  title: string;
}) {
  return (
    <View style={styles.controlBlock}>
      <Text style={styles.controlBlockTitle}>{title}</Text>
      {children}
    </View>
  );
}

function SectionTitle({ subtitle, title }: { subtitle?: string; title: string }) {
  return (
    <View style={styles.sectionHeader}>
      <Text style={styles.sectionTitle}>{title}</Text>
      {subtitle ? <Text style={styles.sectionSubtitle}>{subtitle}</Text> : null}
    </View>
  );
}

function SummaryTile({ label, value }: { label: string; value: string }) {
  return (
    <View style={styles.summaryTile}>
      <Text style={styles.summaryValue}>{value}</Text>
      <Text style={styles.summaryLabel}>{label}</Text>
    </View>
  );
}

function InfoPill({ label }: { label: string }) {
  return (
    <View style={styles.infoPill}>
      <Text style={styles.infoPillText}>{label}</Text>
    </View>
  );
}

function EmptyPanel({ body, title }: { body: string; title: string }) {
  return (
    <View style={styles.emptyPanel}>
      <Text style={styles.emptyTitle}>{title}</Text>
      <Text style={styles.emptyBody}>{body}</Text>
    </View>
  );
}

function ViewToggle({ active, disabled, label, onPress }: ViewToggleProps) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.viewToggle,
        active ? styles.viewToggleActive : null,
        disabled ? styles.viewToggleDisabled : null,
      ]}
    >
      <Text style={[styles.viewToggleText, active ? styles.viewToggleTextActive : null]}>{label}</Text>
    </Pressable>
  );
}

function ControlButton({ disabled, label, onPress, tone = 'primary' }: ControlButtonProps) {
  return (
    <Pressable
      disabled={disabled}
      onPress={onPress}
      style={[
        styles.controlButton,
        tone === 'secondary' ? styles.controlButtonSecondary : null,
        tone === 'ghost' ? styles.controlButtonGhost : null,
        tone === 'danger' ? styles.controlButtonDanger : null,
        disabled ? styles.controlButtonDisabled : null,
      ]}
    >
      <Text
        style={[
          styles.controlButtonLabel,
          tone === 'ghost' ? styles.controlButtonLabelLight : null,
        ]}
      >
        {label}
      </Text>
    </Pressable>
  );
}

function MetricTile({
  accent = 'neutral',
  featured = false,
  highlighted,
  label,
  value,
}: MetricTileProps & {
  highlighted?: boolean;
}) {
  return (
    <View
      style={[
        styles.metricTile,
        featured ? styles.metricTileFeatured : null,
        highlighted ? styles.metricTileFinished : null,
        accent === 'cool' ? styles.metricTileCool : null,
        accent === 'warm' ? styles.metricTileWarm : null,
      ]}
    >
      <Text style={styles.metricLabel}>{label}</Text>
      <Text style={styles.metricValue}>{value}</Text>
    </View>
  );
}

function WallWidgetTile({
  density,
  highlighted,
  widget,
}: WallWidgetTileProps & {
  density: WallDensity;
  highlighted?: boolean;
}) {
  const isCompact = density !== 'standard';
  const isDense = density === 'dense';

  return (
    <View
      style={[
        styles.wallWidgetTile,
        isCompact ? styles.wallWidgetTileCompact : null,
        isDense ? styles.wallWidgetTileDense : null,
        highlighted ? styles.wallWidgetTileFinished : null,
        widget.featured ? styles.wallWidgetTileFeatured : null,
        widget.featured && isCompact ? styles.wallWidgetTileFeaturedCompact : null,
        widget.featured && isDense ? styles.wallWidgetTileFeaturedDense : null,
        widget.accent === 'cool' ? styles.wallWidgetTileCool : null,
        widget.accent === 'warm' ? styles.wallWidgetTileWarm : null,
      ]}
    >
      <Text style={[styles.wallWidgetLabel, isDense ? styles.wallWidgetLabelDense : null]}>
        {widget.label}
      </Text>
      <Text
        style={[
          styles.wallWidgetValue,
          isCompact ? styles.wallWidgetValueCompact : null,
          isDense ? styles.wallWidgetValueDense : null,
          widget.featured ? styles.wallWidgetValueFeatured : null,
          widget.featured && isCompact ? styles.wallWidgetValueFeaturedCompact : null,
          widget.featured && isDense ? styles.wallWidgetValueFeaturedDense : null,
        ]}
      >
        {widget.value}
      </Text>
    </View>
  );
}

function MetricStrip({
  highlighted,
  label,
  value,
}: {
  highlighted?: boolean;
  label: string;
  value: string;
}) {
  return (
    <View style={[styles.metricStrip, highlighted ? styles.metricStripFinished : null]}>
      <Text style={styles.metricStripLabel}>{label}</Text>
      <Text style={styles.metricStripValue}>{value}</Text>
    </View>
  );
}

function LayoutEditToggle({
  active,
  label,
  onPress,
}: {
  active: boolean;
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      onPress={onPress}
      style={[styles.layoutToggle, active ? styles.layoutToggleActive : null]}
    >
      <Text style={[styles.layoutToggleText, active ? styles.layoutToggleTextActive : null]}>
        {label}
      </Text>
    </Pressable>
  );
}

function SwapMachineButton({
  mode,
  onPress,
}: {
  mode: 'idle' | 'selected' | 'target';
  onPress: () => void;
}) {
  const highlighted = mode !== 'idle';

  return (
    <Pressable onPress={onPress} style={[styles.swapButton, highlighted ? styles.swapButtonActive : null]}>
      <Text style={[styles.swapButtonText, highlighted ? styles.swapButtonTextActive : null]}>
        {mode === 'selected' ? 'Cancel' : mode === 'target' ? 'Swap Here' : 'Swap'}
      </Text>
    </Pressable>
  );
}

function EditErgButton({ onPress }: { onPress: () => void }) {
  return (
    <Pressable onPress={onPress} style={styles.swapButton}>
      <Text style={styles.swapButtonText}>Edit</Text>
    </Pressable>
  );
}

function getSwapButtonMode(
  selectedSwapMonitorId: string | null,
  monitorId: string,
): 'idle' | 'selected' | 'target' {
  if (selectedSwapMonitorId == null) {
    return 'idle';
  }

  return selectedSwapMonitorId === monitorId ? 'selected' : 'target';
}

function CrestMark({ compact = false }: { compact?: boolean }) {
  const shieldWidth = compact ? 56 : 88;
  const shieldHeight = compact ? 74 : 116;
  const bannerWidth = compact ? 90 : 144;

  return (
    <View style={styles.crestWrap}>
      <View style={[styles.crestShield, { height: shieldHeight, width: shieldWidth }]}>
        <View style={[styles.crestQuadrant, styles.crestQuadrantTopLeft]} />
        <View style={[styles.crestQuadrant, styles.crestQuadrantTopRight]} />
        <View style={[styles.crestQuadrant, styles.crestQuadrantBottomLeft]} />
        <View style={[styles.crestQuadrant, styles.crestQuadrantBottomRight]} />
        <View style={[styles.crestCrossVertical, { width: compact ? 14 : 20 }]} />
        <View style={[styles.crestCrossHorizontal, { height: compact ? 14 : 20 }]} />
      </View>
      <View
        style={[
          styles.crestTip,
          {
            borderLeftWidth: shieldWidth / 2,
            borderRightWidth: shieldWidth / 2,
            borderTopWidth: compact ? 20 : 30,
          },
        ]}
      />
      <View style={[styles.crestBanner, { width: bannerWidth }]}>
        <Text style={[styles.crestBannerText, compact ? styles.crestBannerTextCompact : null]}>
          VICTURI TE SALUTAMUS
        </Text>
      </View>
    </View>
  );
}

function TargetBadge({
  compact,
  evaluation,
}: {
  compact?: boolean;
  evaluation: CoachTargetEvaluation;
}) {
  return (
    <View style={[styles.targetBadge, compact ? styles.targetBadgeCompact : null, getTargetBadgeStyle(evaluation.badgeTone)]}>
      <Text style={styles.targetBadgeText}>{evaluation.badgeLabel}</Text>
    </View>
  );
}

function BoardCell({ label, wide }: { label: string; wide?: boolean }) {
  return (
    <View style={[styles.boardCell, wide ? styles.boardCellWide : null]}>
      <Text style={styles.boardHeaderText}>{label}</Text>
    </View>
  );
}

function BoardValueCell({
  highlighted,
  primary,
  secondary,
  wide,
}: {
  highlighted?: boolean;
  primary: string;
  secondary?: string;
  wide?: boolean;
}) {
  return (
    <View
      style={[
        styles.boardCell,
        wide ? styles.boardCellWide : null,
        highlighted ? styles.boardCellFinished : null,
      ]}
    >
      <Text style={styles.boardCellPrimary}>{primary}</Text>
      {secondary ? <Text style={styles.boardCellSecondary}>{secondary}</Text> : null}
    </View>
  );
}

function BoardStatusCell({
  staleLabel,
  state,
}: {
  staleLabel?: string;
  state: MonitorConnectionState;
}) {
  return (
    <View style={styles.boardCell}>
      <StatusChip state={state} />
      {staleLabel ? <Text style={styles.boardStatusNote}>{staleLabel}</Text> : null}
    </View>
  );
}

function getSplitSeconds(metrics: MonitorEntry['metrics']) {
  return metrics.splitAveragePaceSecondsPer500m ?? metrics.currentPaceSecondsPer500m;
}

function hasFinishedPm5Workout(metrics: Pm5Metrics) {
  return metrics.workoutState === 10 || metrics.workoutState === 12;
}

function StatusChip({ state }: { state: MonitorConnectionState }) {
  return (
    <View style={[styles.statusChip, getStateChipStyle(state)]}>
      <Text style={styles.statusChipText}>{describeMonitorState(state)}</Text>
    </View>
  );
}

function buildPrimaryWidgets(metrics: MonitorEntry['metrics']): MetricWidget[] {
  const widgetMap: Record<MetricWidgetKey, MetricWidget> = {
    battery: {
      accent: 'neutral',
      key: 'battery',
      label: 'Battery',
      value: formatPercent(metrics.batteryPercent),
    },
    distance: {
      accent: 'cool',
      key: 'distance',
      label: 'Distance',
      value: formatDistance(metrics.distanceMeters),
    },
    drag: {
      accent: 'cool',
      key: 'drag',
      label: 'Drag',
      value: formatPlainNumber(metrics.dragFactor),
    },
    heart: {
      accent: 'neutral',
      key: 'heart',
      label: 'Heart',
      value: formatHeartRate(metrics.heartRate),
    },
    pace: {
      accent: 'neutral',
      featured: true,
      key: 'pace',
      label: '500m Split',
      value: formatPace(getSplitSeconds(metrics)),
    },
    rate: {
      accent: 'neutral',
      featured: true,
      key: 'rate',
      label: 'SPM',
      value: formatPlainNumber(metrics.strokeRate, 'spm'),
    },
    time: {
      accent: 'cool',
      key: 'time',
      label: 'Time',
      value: formatClock(metrics.elapsedTimeSeconds),
    },
    watts: {
      accent: 'neutral',
      key: 'watts',
      label: 'Watts',
      value: formatPlainNumber(metrics.averagePowerWatts, 'W'),
    },
  };

  return DEFAULT_WIDGET_ORDER.map((key) => widgetMap[key]);
}

function buildWallWidgets(metrics: MonitorEntry['metrics'], density: WallDensity): MetricWidget[] {
  return buildPrimaryWidgets(metrics);
}

function isDisplayConnected(monitor: MonitorEntry) {
  return monitor.connectionState === 'connected' || monitor.connectionState === 'disconnecting';
}

function canConnectMonitor(state: MonitorConnectionState) {
  return state === 'discovered' || state === 'disconnected' || state === 'error';
}

function lookupLabel(labels: Record<number, string>, value?: number | null): string | undefined {
  if (value == null) {
    return undefined;
  }

  return labels[value] ?? `Code ${value}`;
}

function describeBluetoothState(state: BluetoothState): string {
  switch (state) {
    case 'poweredOn':
      return 'Powered on';
    case 'poweredOff':
      return 'Powered off';
    case 'unauthorized':
      return 'Unauthorized';
    case 'unsupported':
      return 'Unsupported';
    case 'resetting':
      return 'Resetting';
    case 'unknown':
    default:
      return 'Unknown';
  }
}

function describeMonitorState(state: MonitorConnectionState): string {
  switch (state) {
    case 'connecting':
      return 'Connecting';
    case 'connected':
      return 'Live';
    case 'disconnecting':
      return 'Stopping';
    case 'disconnected':
      return 'Seen';
    case 'error':
      return 'Issue';
    case 'discovered':
    default:
      return 'Ready';
  }
}

function getStateChipStyle(state: MonitorConnectionState) {
  switch (state) {
    case 'connected':
      return styles.statusChipConnected;
    case 'connecting':
    case 'disconnecting':
      return styles.statusChipBusy;
    case 'error':
      return styles.statusChipError;
    default:
      return styles.statusChipIdle;
  }
}

function getBluetoothDotStyle(state: BluetoothState) {
  switch (state) {
    case 'poweredOn':
      return styles.bannerDotReady;
    case 'poweredOff':
    case 'unauthorized':
    case 'unsupported':
      return styles.bannerDotAlert;
    default:
      return styles.bannerDotNeutral;
  }
}

function getDashboardTitle(view: DashboardView) {
  switch (view) {
    case 'board':
      return 'Board';
    case 'detail':
      return 'Detail';
    case 'wall':
    default:
      return 'Wall';
  }
}

function getDashboardSubtitle(view: DashboardView, session: SessionSnapshot) {
  if (view === 'wall') {
    return `Split-first tiles with ${session.leaderboardTitle.toLowerCase()}.`;
  }

  if (view === 'board') {
    return `Compact board with ${session.leaderboardMetricLabel.toLowerCase()}.`;
  }

  return 'Expanded monitor cards.';
}

function getWallDensity(count: number): WallDensity {
  if (count >= 17) {
    return 'dense';
  }

  if (count >= 9) {
    return 'compact';
  }

  return 'standard';
}

function buildErgLayoutSlots(monitors: PresentedMonitor[]): ErgLayoutSlot[] {
  if (monitors.length === 0) {
    return [];
  }

  const slotsByNumber = new Map<number, ErgLayoutSlot>();

  for (const monitor of monitors) {
    const slotNumber = getErgSlotNumber(monitor);
    const ergNumber = monitor.ergNumber || String(slotNumber);
    const isLiveMonitor = isDisplayConnected(monitor);
    const existingSlot = slotsByNumber.get(slotNumber);

    if (!existingSlot || (existingSlot.kind === 'empty' && isLiveMonitor)) {
      slotsByNumber.set(slotNumber, {
        ergNumber,
        key: isLiveMonitor ? monitor.id : `empty-monitor-${slotNumber}`,
        kind: isLiveMonitor ? 'monitor' : 'empty',
        label: `Erg ${ergNumber}`,
        monitor,
        slotNumber,
      });
    }
  }

  const maxSlotNumber = Math.max(...Array.from(slotsByNumber.keys()));
  const paddedSlotCount = Math.max(5, Math.ceil(maxSlotNumber / 5) * 5);
  const layoutSlots: ErgLayoutSlot[] = [];

  for (let slotNumber = 1; slotNumber <= paddedSlotCount; slotNumber += 1) {
    layoutSlots.push(
      slotsByNumber.get(slotNumber) ?? {
        ergNumber: String(slotNumber),
        key: `empty-slot-${slotNumber}`,
        kind: 'empty',
        label: `Erg ${slotNumber}`,
        slotNumber,
      },
    );
  }

  return layoutSlots;
}

function getWallColumns(stageWidth: number, count: number, density: WallDensity) {
  void stageWidth;
  void count;
  void density;

  return 5;
}

function getWallCardWidth(stageWidth: number, columns: number, density: WallDensity) {
  const gap = 14;
  void density;

  return Math.max(96, Math.floor((stageWidth - gap * (columns - 1)) / columns));
}

function buildMirroredRowLayout<T>(items: T[], columns: number) {
  if (columns <= 1 || items.length <= 1) {
    return items;
  }

  const layout: T[] = [];

  for (let index = 0; index < items.length; index += columns) {
    layout.push(...items.slice(index, index + columns).reverse());
  }

  return layout;
}

function getErgSlotNumber(monitor: PresentedMonitor) {
  const parsedErgNumber = Number.parseInt(monitor.ergNumber, 10);

  if (Number.isFinite(parsedErgNumber) && parsedErgNumber > 0) {
    return parsedErgNumber;
  }

  return monitor.laneIndex;
}

function getDenseBoardColumns(stageWidth: number) {
  void stageWidth;

  return 5;
}

function buildManualSessionTemplate(
  mode: SessionMode,
  targetMeters: number,
  intervalConfig: IntervalSessionConfig,
): SessionTemplate {
  const distanceMarkerLabel = formatDistanceMarkerLabel(targetMeters);

  if (mode === 'race_2k') {
    return createSessionTemplate({
      accent: 'work',
      markerEditable: true,
      phaseLabel: 'Marker',
      phaseValue: distanceMarkerLabel,
      raceStyle: true,
      summaryLabel: 'RACE',
      targetMeters,
      title: `${distanceMarkerLabel} Race Presenter`,
    });
  }

  if (mode === 'time_interval') {
    return buildTimeIntervalSessionTemplate({
      accent: 'neutral',
      intervalConfig,
    });
  }

  return createSessionTemplate({
    accent: 'neutral',
    markerEditable: true,
    phaseLabel: 'Marker',
    phaseValue: distanceMarkerLabel,
    summaryLabel: 'OPEN',
    targetMeters,
    title: 'Open Piece',
  });
}

function buildSessionSnapshot(
  template: SessionTemplate,
  elapsedSeconds: number,
  connectedCount: number,
): SessionSnapshot {
  return {
    ...template,
    countdownLabel: 'Clock',
    countdownValue: formatClock(elapsedSeconds, { showTenths: false }),
    detail: template.autoDetectedLabel
      ? `${connectedCount} live  •  Auto-following PM5`
      : `${connectedCount} live`,
  };
}

function detectPm5Workout(
  monitors: PresentedMonitor[],
  manualTargetMeters: number,
): DetectedPm5Workout | null {
  const candidates = monitors
    .map((monitor) => detectPm5WorkoutFromMetrics(monitor.metrics, manualTargetMeters))
    .filter((candidate): candidate is DetectedPm5Workout => candidate != null);

  return pickDominantDetectedPm5Workout(candidates);
}

function detectConfiguredPm5Workout(
  monitors: PresentedMonitor[],
  intervalConfig: IntervalSessionConfig,
): DetectedPm5Workout | null {
  const candidates = monitors
    .map((monitor) => detectConfiguredPm5WorkoutFromMetrics(monitor.metrics, intervalConfig))
    .filter((candidate): candidate is DetectedPm5Workout => candidate != null);

  return pickDominantDetectedPm5Workout(candidates);
}

function pickDominantDetectedPm5Workout(candidates: DetectedPm5Workout[]) {
  if (candidates.length === 0) {
    return null;
  }

  const signatures = new Map<string, { count: number; candidate: DetectedPm5Workout }>();

  for (const candidate of candidates) {
    const existing = signatures.get(candidate.signature);

    signatures.set(candidate.signature, {
      candidate,
      count: (existing?.count ?? 0) + 1,
    });
  }

  const ranked = Array.from(signatures.values()).sort((left, right) => right.count - left.count);
  const leader = ranked[0];
  const runnerUp = ranked[1];

  if (!leader) {
    return null;
  }

  if (runnerUp && runnerUp.count === leader.count) {
    return null;
  }

  if (leader.count < Math.ceil(candidates.length / 2)) {
    return null;
  }

  return leader.candidate;
}

function detectConfiguredPm5WorkoutFromMetrics(
  metrics: Pm5Metrics,
  intervalConfig: IntervalSessionConfig,
): DetectedPm5Workout | null {
  if (metrics.workoutType !== 6) {
    return null;
  }

  const workSeconds = getWorkoutDurationSeconds(metrics);
  const restSeconds = metrics.restTimeSeconds;

  if (
    !matchesSessionDuration(workSeconds, intervalConfig.workSeconds) ||
    !matchesSessionDuration(restSeconds, intervalConfig.restSeconds)
  ) {
    return null;
  }

  if (metrics.intervalCount != null && metrics.intervalCount > 0 && metrics.intervalCount !== intervalConfig.sets) {
    return null;
  }

  return {
    signature: `configured-time-interval:${intervalConfig.workSeconds}:${intervalConfig.restSeconds}:${intervalConfig.sets}:${intervalConfig.targetMeters}`,
    ...buildTimeIntervalSessionTemplate({
      accent: getDetectedSessionAccent(metrics.workoutState),
      autoDetectedLabel: `Auto from PM5: ${formatTimeIntervalStructureLabel(intervalConfig)}`,
      intervalConfig,
    }),
  };
}

function detectPm5WorkoutFromMetrics(
  metrics: Pm5Metrics,
  manualTargetMeters: number,
): DetectedPm5Workout | null {
  const workoutType = metrics.workoutType;

  if (workoutType == null) {
    return null;
  }

  const durationLabel = formatWorkoutDurationLabel(metrics);
  const durationMeters = getWorkoutDurationMeters(metrics);
  const restLabel = formatWorkoutRestLabel(metrics);
  const accent = getDetectedSessionAccent(metrics.workoutState);

  switch (workoutType) {
    case 0:
    case 1:
      return {
        signature: `open:${manualTargetMeters}`,
        ...createSessionTemplate({
          accent: 'neutral',
          autoDetectedLabel: 'Auto from PM5: Just row',
          markerEditable: true,
          phaseLabel: 'Mode',
          phaseValue: 'Just row',
          summaryLabel: 'JUST ROW',
          targetMeters: manualTargetMeters,
          title: 'Just Row',
        }),
      };
    case 2:
    case 3: {
      const targetMeters = durationMeters;

      if (targetMeters == null) {
        return null;
      }

      const distanceLabel = formatDistanceMarkerLabel(targetMeters);

      return {
        signature: `distance:${targetMeters}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${distanceLabel} piece`,
          markerEditable: false,
          phaseLabel: 'Target',
          phaseValue: distanceLabel,
          raceStyle: true,
          summaryLabel: distanceLabel.toUpperCase(),
          targetMeters,
          title: `${distanceLabel} Piece`,
        }),
      };
    }
    case 4:
    case 5: {
      const timeLabel = durationLabel ?? 'Timed piece';

      return {
        signature: `time:${metrics.workoutDurationType ?? 'na'}:${metrics.workoutDurationValue ?? 'na'}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${timeLabel}`,
          markerEditable: false,
          phaseLabel: 'Target',
          phaseValue: timeLabel,
          summaryLabel: durationLabel ? `${durationLabel} TIME` : 'TIME',
          targetMeters: 500,
          title: `${timeLabel} Time Piece`,
        }),
      };
    }
    case 6: {
      const workLabel = durationLabel ?? 'Work';
      const structureLabel = `${workLabel} on / ${restLabel} off`;

      return {
        signature: `time-interval:${metrics.workoutDurationValue ?? 'na'}:${metrics.restTimeSeconds ?? 'na'}:${metrics.restDistanceMeters ?? 'na'}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${structureLabel}`,
          markerEditable: true,
          phaseLabel: 'Structure',
          phaseValue: structureLabel,
          summaryLabel: 'TIME INT',
          targetMeters: manualTargetMeters,
          title: 'Time Interval',
        }),
      };
    }
    case 7: {
      const targetMeters = durationMeters ?? manualTargetMeters;
      const distanceLabel = formatDistanceMarkerLabel(targetMeters);
      const structureLabel = `${distanceLabel} on / ${restLabel} off`;

      return {
        signature: `distance-interval:${targetMeters}:${metrics.restTimeSeconds ?? 'na'}:${metrics.restDistanceMeters ?? 'na'}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${structureLabel}`,
          markerEditable: false,
          phaseLabel: 'Structure',
          phaseValue: structureLabel,
          summaryLabel: `${distanceLabel.toUpperCase()} INT`,
          targetMeters,
          title: 'Distance Interval',
        }),
      };
    }
    case 8:
    case 9: {
      const targetMeters = durationMeters ?? 500;
      const phaseValue =
        durationLabel && restLabel !== 'No rest'
          ? `${durationLabel} / ${restLabel}`
          : durationLabel ?? lookupLabel(WORKOUT_TYPE_LABELS, workoutType) ?? 'Variable interval';

      return {
        signature: `variable:${workoutType}:${metrics.workoutDurationType ?? 'na'}:${metrics.workoutDurationValue ?? 'na'}:${metrics.restTimeSeconds ?? 'na'}:${metrics.restDistanceMeters ?? 'na'}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${phaseValue}`,
          markerEditable: false,
          phaseLabel: 'Mode',
          phaseValue,
          summaryLabel: 'VARIABLE',
          targetMeters,
          title: lookupLabel(WORKOUT_TYPE_LABELS, workoutType) ?? 'Variable Interval',
        }),
      };
    }
    default: {
      const targetMeters = durationMeters ?? 500;
      const label = durationLabel ?? lookupLabel(WORKOUT_TYPE_LABELS, workoutType) ?? 'Workout';

      return {
        signature: `workout:${workoutType}:${metrics.workoutDurationType ?? 'na'}:${metrics.workoutDurationValue ?? 'na'}`,
        ...createSessionTemplate({
          accent,
          autoDetectedLabel: `Auto from PM5: ${label}`,
          markerEditable: false,
          phaseLabel: 'Target',
          phaseValue: label,
          summaryLabel: 'PM5',
          targetMeters,
          title: lookupLabel(WORKOUT_TYPE_LABELS, workoutType) ?? 'PM5 Workout',
        }),
      };
    }
  }
}

function createSessionTemplate({
  accent = 'neutral',
  autoDetectedLabel,
  markerEditable,
  phaseLabel,
  phaseValue,
  raceStyle = false,
  summaryLabel,
  targetMeters,
  title,
}: {
  accent?: SessionAccent;
  autoDetectedLabel?: string;
  markerEditable: boolean;
  phaseLabel: string;
  phaseValue: string;
  raceStyle?: boolean;
  summaryLabel: string;
  targetMeters: number;
  title: string;
}): SessionTemplate {
  const distanceMarkerLabel = formatDistanceMarkerLabel(targetMeters);

  return {
    accent,
    autoDetectedLabel,
    leaderboardMetricLabel: `Proj ${distanceMarkerLabel}`,
    leaderboardTitle: raceStyle
      ? 'Shortest Projected Finish'
      : `Projected ${distanceMarkerLabel} Leader`,
    markerEditable,
    phaseLabel,
    phaseValue,
    summaryLabel,
    targetMeters,
    title,
  };
}

function buildTimeIntervalSessionTemplate({
  accent,
  autoDetectedLabel,
  intervalConfig,
}: {
  accent: SessionAccent;
  autoDetectedLabel?: string;
  intervalConfig: IntervalSessionConfig;
}): SessionTemplate {
  return createSessionTemplate({
    accent,
    autoDetectedLabel,
    markerEditable: true,
    phaseLabel: 'Structure',
    phaseValue: formatTimeIntervalStructureLabel(intervalConfig),
    summaryLabel: 'TIME INT',
    targetMeters: intervalConfig.targetMeters,
    title: `${intervalConfig.sets} x ${formatSessionDurationInputValue(intervalConfig.workSeconds)} / ${formatSessionDurationInputValue(intervalConfig.restSeconds)}`,
  });
}

function getWorkoutDurationSeconds(metrics: Pm5Metrics) {
  if (metrics.workoutDurationType !== 0 || metrics.workoutDurationValue == null) {
    return undefined;
  }

  return metrics.workoutDurationValue / 100;
}

function getWorkoutDurationMeters(metrics: Pm5Metrics) {
  if (metrics.workoutDurationType !== 0x80 || metrics.workoutDurationValue == null) {
    return undefined;
  }

  return metrics.workoutDurationValue;
}

function formatWorkoutDurationLabel(metrics: Pm5Metrics) {
  if (metrics.workoutDurationValue == null) {
    return undefined;
  }

  switch (metrics.workoutDurationType) {
    case 0:
      return formatSessionDurationLabel(getWorkoutDurationSeconds(metrics));
    case 0x40:
      return formatPlainNumber(metrics.workoutDurationValue, 'cal');
    case 0x80:
      return formatDistanceMarkerLabel(metrics.workoutDurationValue);
    case 0xc0:
      return formatPlainNumber(metrics.workoutDurationValue, 'watt-min');
    default:
      return undefined;
  }
}

function formatWorkoutRestLabel(metrics: Pm5Metrics) {
  if (metrics.restTimeSeconds != null && metrics.restTimeSeconds > 0) {
    return formatSessionDurationLabel(metrics.restTimeSeconds) ?? 'Rest';
  }

  if (metrics.restDistanceMeters != null && metrics.restDistanceMeters > 0) {
    return formatDistanceMarkerLabel(Math.round(metrics.restDistanceMeters));
  }

  return 'No rest';
}

function formatSessionDurationLabel(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return undefined;
  }

  return formatClock(value, { showTenths: false });
}

function formatSessionDurationInputValue(value: number) {
  return formatSessionDurationLabel(value) ?? String(value);
}

function formatTimeIntervalStructureLabel(intervalConfig: IntervalSessionConfig) {
  return `${formatSessionDurationInputValue(intervalConfig.workSeconds)} on / ${formatSessionDurationInputValue(intervalConfig.restSeconds)} off  •  ${intervalConfig.sets} sets`;
}

function matchesSessionDuration(left?: number | null, right?: number | null) {
  if (left == null || right == null) {
    return false;
  }

  return Math.abs(left - right) < 0.5;
}

function getDetectedSessionAccent(workoutState?: number | null): SessionAccent {
  switch (workoutState) {
    case 3:
    case 6:
    case 7:
    case 8:
    case 9:
      return 'rest';
    case 1:
    case 4:
    case 5:
      return 'work';
    default:
      return 'neutral';
  }
}

function buildLeaderboard(monitors: PresentedMonitor[], targetMeters: number): LeaderboardEntry[] {
  const ranked = monitors
    .map((monitor) => ({
      currentDistanceMeters: monitor.metrics.distanceMeters,
      currentPaceSecondsPer500m: getSplitSeconds(monitor.metrics),
      id: monitor.id,
      name: monitor.presentationName,
      projectedTimeSeconds: getProjectedTimeSeconds(monitor, targetMeters),
      rank: 0,
    }))
    .sort((left, right) => {
      if (left.projectedTimeSeconds == null && right.projectedTimeSeconds == null) {
        return left.name.localeCompare(right.name);
      }

      if (left.projectedTimeSeconds == null) {
        return 1;
      }

      if (right.projectedTimeSeconds == null) {
        return -1;
      }

      if (left.projectedTimeSeconds !== right.projectedTimeSeconds) {
        return left.projectedTimeSeconds - right.projectedTimeSeconds;
      }

      return (right.currentDistanceMeters ?? 0) - (left.currentDistanceMeters ?? 0);
    });

  return ranked.map((entry, index) => ({
    ...entry,
    rank: index + 1,
  }));
}

function getProjectedTimeSeconds(monitor: MonitorEntry, targetMeters: number) {
  const currentPace = monitor.metrics.currentPaceSecondsPer500m;
  const distance = monitor.metrics.distanceMeters ?? 0;
  const elapsed = monitor.metrics.elapsedTimeSeconds ?? 0;

  if (currentPace == null) {
    return undefined;
  }

  if (distance >= targetMeters) {
    return elapsed;
  }

  const remainingMeters = Math.max(0, targetMeters - distance);
  return elapsed + (remainingMeters / 500) * currentPace;
}

function formatProjectedTime(monitor: MonitorEntry, targetMeters: number) {
  return formatProjectedSeconds(getProjectedTimeSeconds(monitor, targetMeters));
}

function formatProjectedSeconds(value?: number) {
  return formatClock(value, { showTenths: false });
}

function parseDistanceMarkerMeters(value: string) {
  const normalized = value.trim().toLowerCase();

  if (!normalized) {
    return null;
  }

  const hasKilometerSuffix = normalized.endsWith('k');
  const numericPortion = normalized.replace(/k$/, '').replace(/m$/, '').trim();
  const parsedValue = Number.parseFloat(numericPortion);

  if (!Number.isFinite(parsedValue) || parsedValue <= 0) {
    return null;
  }

  const meters = hasKilometerSuffix ? parsedValue * 1000 : parsedValue;
  return clampNumber(Math.round(meters), 100, 20000);
}

function parseSessionDurationInputSeconds(value: string) {
  const normalized = value.trim();

  if (!normalized) {
    return null;
  }

  if (/^\d+$/.test(normalized)) {
    return clampNumber(Number.parseInt(normalized, 10), 1, 36000);
  }

  const parts = normalized.split(':');

  if (parts.length < 2 || parts.length > 3) {
    return null;
  }

  let totalSeconds = 0;

  for (const part of parts) {
    if (!/^\d+$/.test(part)) {
      return null;
    }

    totalSeconds = totalSeconds * 60 + Number.parseInt(part, 10);
  }

  return clampNumber(totalSeconds, 1, 36000);
}

function parseIntervalSetCount(value: string) {
  const normalized = value.trim();

  if (!/^\d+$/.test(normalized)) {
    return null;
  }

  return clampNumber(Number.parseInt(normalized, 10), 1, 99);
}

function formatDistanceMarkerLabel(targetMeters: number) {
  if (targetMeters >= 1000) {
    const kilometers = targetMeters / 1000;
    const compactValue = Number.isInteger(kilometers) ? kilometers.toString() : kilometers.toFixed(1);
    return `${compactValue.replace(/\.0$/, '')}k`;
  }

  return `${targetMeters}m`;
}

function captureMetricsBaseline(metrics: Pm5Metrics): Pm5Metrics {
  return {
    distanceMeters: metrics.distanceMeters,
    elapsedTimeSeconds: metrics.elapsedTimeSeconds,
    strokeCount: metrics.strokeCount,
    totalCalories: metrics.totalCalories,
    totalWattMinutes: metrics.totalWattMinutes,
    totalWorkDistanceMeters: metrics.totalWorkDistanceMeters,
  };
}

function applyMetricsBaseline(metrics: Pm5Metrics, baseline?: Pm5Metrics): Pm5Metrics {
  if (!baseline) {
    return metrics;
  }

  return {
    ...metrics,
    distanceMeters: subtractMetricBaseline(metrics.distanceMeters, baseline.distanceMeters),
    elapsedTimeSeconds: subtractMetricBaseline(metrics.elapsedTimeSeconds, baseline.elapsedTimeSeconds),
    strokeCount: subtractMetricBaseline(metrics.strokeCount, baseline.strokeCount),
    totalCalories: subtractMetricBaseline(metrics.totalCalories, baseline.totalCalories),
    totalWattMinutes: subtractMetricBaseline(metrics.totalWattMinutes, baseline.totalWattMinutes),
    totalWorkDistanceMeters: subtractMetricBaseline(
      metrics.totalWorkDistanceMeters,
      baseline.totalWorkDistanceMeters,
    ),
  };
}

function subtractMetricBaseline(currentValue?: number, baselineValue?: number) {
  if (currentValue == null) {
    return undefined;
  }

  if (baselineValue == null || currentValue < baselineValue) {
    return currentValue;
  }

  return Math.max(0, currentValue - baselineValue);
}

function getTargetBadgeStyle(tone: CoachTargetTone) {
  switch (tone) {
    case 'success':
      return styles.targetBadgeSuccess;
    case 'warning':
      return styles.targetBadgeWarning;
    case 'danger':
      return styles.targetBadgeDanger;
    case 'muted':
    default:
      return styles.targetBadgeMuted;
  }
}

function getTargetSurfaceStyle(tone: CoachTargetTone) {
  switch (tone) {
    case 'success':
      return styles.targetSurfaceSuccess;
    case 'warning':
      return styles.targetSurfaceWarning;
    case 'danger':
      return styles.targetSurfaceDanger;
    case 'muted':
    default:
      return styles.targetSurfaceMuted;
  }
}

function getTargetBoardRowStyle(tone: CoachTargetTone) {
  switch (tone) {
    case 'success':
      return styles.boardRowSuccess;
    case 'warning':
      return styles.boardRowWarning;
    case 'danger':
      return styles.boardRowDanger;
    case 'muted':
    default:
      return styles.boardRowMuted;
  }
}

const SESSION_PRESETS: SessionPreset[] = [
  {
    label: '2K Race',
    mode: 'race_2k',
    targetMeters: 2000,
  },
  {
    label: '8 x 1:00/1:00',
    mode: 'time_interval',
    restSeconds: 60,
    sets: 8,
    targetMeters: 500,
    workSeconds: 60,
  },
  {
    label: '10 x 0:45/0:15',
    mode: 'time_interval',
    restSeconds: 15,
    sets: 10,
    targetMeters: 500,
    workSeconds: 45,
  },
  {
    label: '4 x 2:00/1:00',
    mode: 'time_interval',
    restSeconds: 60,
    sets: 4,
    targetMeters: 2000,
    workSeconds: 120,
  },
] as const;

const DEMO_SIMULATOR_PROFILES = [
  {
    baseHeartRate: 158,
    basePaceSeconds: 104.6,
    batteryPercent: 94,
    dragFactor: 121,
    strokeRate: 33,
  },
  {
    baseHeartRate: 161,
    basePaceSeconds: 106.9,
    batteryPercent: 92,
    dragFactor: 123,
    strokeRate: 34,
  },
  {
    baseHeartRate: 164,
    basePaceSeconds: 109.1,
    batteryPercent: 90,
    dragFactor: 125,
    strokeRate: 35,
  },
  {
    baseHeartRate: 167,
    basePaceSeconds: 111.8,
    batteryPercent: 88,
    dragFactor: 127,
    strokeRate: 35,
  },
  {
    baseHeartRate: 162,
    basePaceSeconds: 108.2,
    batteryPercent: 91,
    dragFactor: 124,
    strokeRate: 34,
  },
  {
    baseHeartRate: 169,
    basePaceSeconds: 113.6,
    batteryPercent: 87,
    dragFactor: 129,
    strokeRate: 36,
  },
  {
    baseHeartRate: 171,
    basePaceSeconds: 116.2,
    batteryPercent: 85,
    dragFactor: 131,
    strokeRate: 36,
  },
  {
    baseHeartRate: 173,
    basePaceSeconds: 118.4,
    batteryPercent: 83,
    dragFactor: 133,
    strokeRate: 37,
  },
] as const;

function buildSessionFileHint(sessionAnchorMs: number, title: string) {
  const anchoredAt = new Date(sessionAnchorMs);
  const timestamp = [
    anchoredAt.getFullYear(),
    padTimePart(anchoredAt.getMonth() + 1),
    padTimePart(anchoredAt.getDate()),
  ].join('-');
  const time = [
    padTimePart(anchoredAt.getHours()),
    padTimePart(anchoredAt.getMinutes()),
    padTimePart(anchoredAt.getSeconds()),
  ].join('-');
  const slug = sanitizeSessionSlug(title);

  return slug ? `${timestamp}_${time}_${slug}` : `${timestamp}_${time}`;
}

function sanitizeSessionSlug(value: string) {
  return value
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
}

function padTimePart(value: number) {
  return String(value).padStart(2, '0');
}

function getSignalAgeSeconds(metrics: Pm5Metrics, nowMs = Date.now()) {
  if (metrics.updatedAt == null || !Number.isFinite(metrics.updatedAt)) {
    return null;
  }

  if (hasFinishedPm5Workout(metrics)) {
    return null;
  }

  return Math.max(0, Math.floor((nowMs - metrics.updatedAt) / 1000));
}

function isMonitorSignalStale(metrics: Pm5Metrics, nowMs = Date.now()) {
  const ageSeconds = getSignalAgeSeconds(metrics, nowMs);

  return ageSeconds != null && ageSeconds >= STALE_SIGNAL_THRESHOLD_SECONDS;
}

function getSignalStaleLabel(metrics: Pm5Metrics) {
  const ageSeconds = getSignalAgeSeconds(metrics);

  if (ageSeconds == null || ageSeconds < STALE_SIGNAL_THRESHOLD_SECONDS) {
    return undefined;
  }

  return `Stale ${ageSeconds}s`;
}

function buildDemoSimulatorMonitors(
  config: DemoSimulatorConfig,
  nowMs: number,
): MonitorEntry[] {
  return Array.from({ length: config.count }, (_, index) =>
    buildDemoSimulatorMonitor(config, DEMO_SIMULATOR_PROFILES[index % DEMO_SIMULATOR_PROFILES.length], index, nowMs),
  );
}

function buildDemoSimulatorMonitor(
  config: DemoSimulatorConfig,
  profile: (typeof DEMO_SIMULATOR_PROFILES)[number],
  index: number,
  nowMs: number,
): MonitorEntry {
  const metrics =
    config.mode === 'time_interval'
      ? buildTimedIntervalSimulatorMetrics(config, profile, index, nowMs)
      : buildPieceSimulatorMetrics(config, profile, index, nowMs);

  return {
    connectionState: 'connected',
    id: `${DEMO_SIMULATOR_ID_PREFIX}${index + 1}`,
    isSaved: false,
    lastSeenAt: nowMs,
    metrics,
    name: `PM5 Simulator ${index + 1}`,
    rssi: -40 - index,
  };
}

function buildTimedIntervalSimulatorMetrics(
  config: DemoSimulatorConfig,
  profile: (typeof DEMO_SIMULATOR_PROFILES)[number],
  index: number,
  nowMs: number,
): Pm5Metrics {
  const { restSeconds, sets, workSeconds } = config.intervalConfig;
  const elapsedSeconds = Math.max(0, (nowMs - config.startedAtMs) / 1000);
  const elapsedWholeSeconds = Math.floor(elapsedSeconds);
  const totalDurationSeconds =
    workSeconds * sets + Math.max(sets - 1, 0) * restSeconds;
  const finished = elapsedWholeSeconds >= totalDurationSeconds;
  let completedRounds = 0;
  let currentRoundNumber = 1;
  let displayedRoundNumber = 1;
  let currentRoundElapsedSeconds = 0;
  let inWorkInterval = false;
  let workoutState = 3;

  if (finished) {
    completedRounds = sets;
    currentRoundNumber = sets;
    displayedRoundNumber = sets;
    currentRoundElapsedSeconds = workSeconds;
    workoutState = 12;
  } else if (restSeconds === 0 && elapsedWholeSeconds > 0 && elapsedWholeSeconds % workSeconds === 0) {
    completedRounds = Math.min(sets, elapsedWholeSeconds / workSeconds);
    currentRoundNumber = Math.min(sets, completedRounds + 1);
    displayedRoundNumber = Math.max(1, completedRounds);
    currentRoundElapsedSeconds = workSeconds;
    workoutState = completedRounds >= sets ? 12 : 3;
  } else {
    const cycleLengthSeconds = workSeconds + restSeconds;
    const completedCycles = Math.floor(elapsedSeconds / cycleLengthSeconds);
    const cycleElapsedSeconds = elapsedSeconds - completedCycles * cycleLengthSeconds;

    if (cycleElapsedSeconds < workSeconds) {
      inWorkInterval = true;
      completedRounds = completedCycles;
      currentRoundNumber = Math.min(sets, completedCycles + 1);
      displayedRoundNumber = currentRoundNumber;
      currentRoundElapsedSeconds = cycleElapsedSeconds;
      workoutState = 5;
    } else {
      completedRounds = Math.min(sets, completedCycles + 1);
      currentRoundNumber = Math.min(sets, completedRounds + 1);
      displayedRoundNumber = Math.max(1, completedRounds);
      currentRoundElapsedSeconds = workSeconds;
      workoutState = 3;
    }
  }

  const splitIntervalNumber = Math.max(1, Math.min(sets, displayedRoundNumber));
  const currentRoundPaceSeconds = getDemoRoundPaceSeconds(profile, index, splitIntervalNumber);
  let distanceMeters = 0;
  let accumulatedWorkSeconds = 0;

  for (let roundNumber = 1; roundNumber <= completedRounds; roundNumber += 1) {
    const roundPaceSeconds = getDemoRoundPaceSeconds(profile, index, roundNumber);
    distanceMeters += (workSeconds / roundPaceSeconds) * 500;
    accumulatedWorkSeconds += workSeconds;
  }

  if (inWorkInterval) {
    distanceMeters += (currentRoundElapsedSeconds / currentRoundPaceSeconds) * 500;
    accumulatedWorkSeconds += currentRoundElapsedSeconds;
  }

  const averagePaceSecondsPer500m =
    distanceMeters > 0 && accumulatedWorkSeconds > 0
      ? (accumulatedWorkSeconds / distanceMeters) * 500
      : currentRoundPaceSeconds;
  const intensityFactor = totalDurationSeconds > 0 ? accumulatedWorkSeconds / totalDurationSeconds : 0;
  const simulatedHeartRate = clampNumber(
    Math.round(
      profile.baseHeartRate +
        intensityFactor * 22 +
        (inWorkInterval ? 6 : completedRounds > 0 ? 3 : 0),
    ),
    118,
    198,
  );
  const simulatedStrokeRate = clampNumber(
    Math.round(
      profile.strokeRate +
        (inWorkInterval ? 1 : -1) +
        Math.sin(elapsedSeconds / 9 + index) * 2,
    ),
    24,
    42,
  );
  const latestSplitDistanceMeters = (workSeconds / currentRoundPaceSeconds) * 500;

  return {
    averagePaceSecondsPer500m,
    batteryPercent: profile.batteryPercent,
    currentPaceSecondsPer500m: inWorkInterval ? currentRoundPaceSeconds : undefined,
    distanceMeters,
    dragFactor: profile.dragFactor,
    elapsedTimeSeconds: Math.min(elapsedSeconds, totalDurationSeconds),
    heartRate: simulatedHeartRate,
    intervalCount: sets,
    lastSplitDistanceMeters: completedRounds > 0 ? latestSplitDistanceMeters : undefined,
    lastSplitTimeSeconds: completedRounds > 0 ? workSeconds : undefined,
    restTimeSeconds: restSeconds,
    screenNumber: index + 1,
    splitAveragePaceSecondsPer500m: currentRoundPaceSeconds,
    splitIntervalDistanceMeters: inWorkInterval
      ? (currentRoundElapsedSeconds / currentRoundPaceSeconds) * 500
      : latestSplitDistanceMeters,
    splitIntervalNumber,
    splitIntervalTimeSeconds: inWorkInterval ? currentRoundElapsedSeconds : workSeconds,
    strokeCount: Math.round(accumulatedWorkSeconds * (simulatedStrokeRate / 60)),
    strokeRate: simulatedStrokeRate,
    totalWorkDistanceMeters: distanceMeters,
    updatedAt: nowMs,
    workoutDurationType: 0,
    workoutDurationValue: workSeconds * 100,
    workoutState,
    workoutType: 6,
  };
}

function buildPieceSimulatorMetrics(
  config: DemoSimulatorConfig,
  profile: (typeof DEMO_SIMULATOR_PROFILES)[number],
  index: number,
  nowMs: number,
): Pm5Metrics {
  const targetMeters = clampNumber(config.targetMeters, 250, 10000);
  const elapsedSeconds = Math.max(0, (nowMs - config.startedAtMs) / 1000);
  const averagePaceSecondsPer500m = getDemoPiecePaceSeconds(profile, index, targetMeters);
  const finishTimeSeconds = (targetMeters / 500) * averagePaceSecondsPer500m;
  const finished = elapsedSeconds >= finishTimeSeconds;
  const activeElapsedSeconds = Math.min(elapsedSeconds, finishTimeSeconds);
  const currentPaceSecondsPer500m = finished
    ? averagePaceSecondsPer500m
    : averagePaceSecondsPer500m * (1 + Math.sin(elapsedSeconds / 7 + index) * 0.025);
  const distanceMeters = Math.min(
    targetMeters,
    (activeElapsedSeconds / averagePaceSecondsPer500m) * 500,
  );
  const completionRatio = targetMeters > 0 ? distanceMeters / targetMeters : 0;
  const simulatedHeartRate = clampNumber(
    Math.round(profile.baseHeartRate + completionRatio * 20),
    118,
    198,
  );
  const simulatedStrokeRate = clampNumber(
    Math.round(profile.strokeRate + completionRatio * 3 + Math.sin(elapsedSeconds / 8 + index) * 1.5),
    24,
    42,
  );
  const raceWorkout = config.mode === 'race_2k';

  return {
    averagePaceSecondsPer500m,
    batteryPercent: profile.batteryPercent,
    currentPaceSecondsPer500m,
    distanceMeters,
    dragFactor: profile.dragFactor,
    elapsedTimeSeconds: activeElapsedSeconds,
    heartRate: simulatedHeartRate,
    intervalCount: 1,
    lastSplitDistanceMeters: finished ? targetMeters : undefined,
    lastSplitTimeSeconds: finished ? finishTimeSeconds : undefined,
    screenNumber: index + 1,
    splitAveragePaceSecondsPer500m: averagePaceSecondsPer500m,
    strokeCount: Math.round(activeElapsedSeconds * (simulatedStrokeRate / 60)),
    strokeRate: simulatedStrokeRate,
    totalWorkDistanceMeters: distanceMeters,
    updatedAt: nowMs,
    workoutDurationType: raceWorkout ? 0x80 : undefined,
    workoutDurationValue: raceWorkout ? targetMeters : undefined,
    workoutState: finished ? 12 : 5,
    workoutType: raceWorkout ? 2 : 0,
  };
}

function getDemoPiecePaceSeconds(
  profile: (typeof DEMO_SIMULATOR_PROFILES)[number],
  index: number,
  targetMeters: number,
) {
  const distanceFactor = targetMeters >= 2000 ? 4.8 : targetMeters >= 1000 ? 2.3 : 0;

  return profile.basePaceSeconds + distanceFactor + index * 0.35;
}

function getDemoRoundPaceSeconds(
  profile: (typeof DEMO_SIMULATOR_PROFILES)[number],
  index: number,
  roundNumber: number,
) {
  const roundDriftSeconds = (roundNumber - 1) * 0.6;
  const alternatingKickSeconds = ((roundNumber + index) % 2 === 0 ? -0.5 : 0.5) + Math.sin(roundNumber + index) * 0.25;

  return Math.max(88, profile.basePaceSeconds + roundDriftSeconds + alternatingKickSeconds);
}

function buildDemo500Pm5Monitors(): MonitorEntry[] {
  const seededAt = Date.now();

  return DEMO_500_PM5_RESULTS.map((result, index) => ({
    connectionState: 'connected',
    id: `${DEMO_PM5_ID_PREFIX}${index + 1}`,
    isSaved: false,
    lastSeenAt: seededAt,
    metrics: {
      averagePaceSecondsPer500m: result.timeSeconds,
      batteryPercent: 92 - index * 4,
      currentPaceSecondsPer500m: result.timeSeconds,
      distanceMeters: 500,
      elapsedTimeSeconds: result.timeSeconds,
      heartRate: result.heartRate,
      intervalCount: 1,
      lastSplitDistanceMeters: 500,
      lastSplitTimeSeconds: result.timeSeconds,
      splitAveragePaceSecondsPer500m: result.timeSeconds,
      strokeCount: result.strokeCount,
      strokeRate: result.strokeRate,
      totalWorkDistanceMeters: 500,
      updatedAt: seededAt,
      workoutDurationType: 0x80,
      workoutDurationValue: 500,
      workoutState: 12,
      workoutType: 2,
    },
    name: `PM5 Demo ${index + 1}`,
    rssi: -42 - index,
  }));
}

function clampNumber(value: number, min: number, max: number) {
  return Math.max(min, Math.min(max, value));
}

const DEMO_500_PM5_RESULTS = [
  {
    heartRate: 178,
    strokeCount: 34,
    strokeRate: 38,
    timeSeconds: 91.6,
  },
  {
    heartRate: 174,
    strokeCount: 35,
    strokeRate: 37,
    timeSeconds: 94.2,
  },
  {
    heartRate: 181,
    strokeCount: 33,
    strokeRate: 39,
    timeSeconds: 89.8,
  },
  {
    heartRate: 171,
    strokeCount: 36,
    strokeRate: 36,
    timeSeconds: 96.4,
  },
] as const;

const styles = StyleSheet.create({
  actionButton: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 38,
    minWidth: 106,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  actionButtonDarkText: {
    color: CREST_CHARCOAL,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  actionButtonDisabled: {
    opacity: 0.44,
  },
  actionButtonLightText: {
    color: CREST_IVORY,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  availableActions: {
    gap: 10,
    justifyContent: 'center',
  },
  availableHint: {
    color: CREST_PARCHMENT,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 6,
  },
  availableInfo: {
    flex: 1,
    paddingRight: 14,
  },
  availableMeta: {
    color: CREST_SMOKE,
    fontSize: 12,
    lineHeight: 18,
    marginTop: 4,
  },
  availableName: {
    color: CREST_IVORY,
    flex: 1,
    fontSize: 17,
    fontWeight: '800',
  },
  availableRow: {
    backgroundColor: 'rgba(19, 17, 20, 0.88)',
    borderColor: CREST_LINE,
    borderRadius: 22,
    borderWidth: 1,
    flexDirection: 'row',
    padding: 16,
  },
  availableTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  background: {
    flex: 1,
  },
  banner: {
    alignItems: 'center',
    backgroundColor: 'rgba(32, 29, 32, 0.88)',
    borderColor: CREST_LINE_STRONG,
    borderRadius: 20,
    borderWidth: 1,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  bannerDot: {
    borderRadius: 5,
    height: 10,
    width: 10,
  },
  bannerDotAlert: {
    backgroundColor: CREST_PARCHMENT,
  },
  bannerDotNeutral: {
    backgroundColor: CREST_SMOKE,
  },
  bannerDotReady: {
    backgroundColor: CREST_GREEN,
  },
  bannerText: {
    color: CREST_IVORY,
    flex: 1,
    fontSize: 14,
    lineHeight: 20,
  },
  boardCell: {
    borderRightColor: CREST_LINE,
    borderRightWidth: 1,
    justifyContent: 'center',
    minHeight: 70,
    paddingHorizontal: 12,
    width: 122,
  },
  boardCellPrimary: {
    color: CREST_IVORY,
    fontSize: 14,
    fontWeight: '700',
  },
  boardCellSecondary: {
    color: CREST_SMOKE,
    fontSize: 11,
    marginTop: 4,
  },
  boardStatusNote: {
    color: CREST_PARCHMENT,
    fontSize: 10,
    marginTop: 6,
  },
  boardCellWide: {
    width: 230,
  },
  boardCellFinished: {
    backgroundColor: FINISH_HIGHLIGHT_SOFT,
    borderColor: FINISH_HIGHLIGHT,
    borderWidth: 2,
  },
  boardHeaderRow: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  boardHeaderText: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  boardRow: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
    borderBottomColor: CREST_LINE,
    borderBottomWidth: 1,
    flexDirection: 'row',
  },
  boardRowDanger: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  boardRowMuted: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
  },
  boardRowSuccess: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  boardRowWarning: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  boardTable: {
    borderColor: CREST_LINE,
    borderRadius: 20,
    borderWidth: 1,
    overflow: 'hidden',
  },
  boardRowSelected: {
    borderColor: CREST_PARCHMENT,
    borderWidth: 1,
  },
  denseBoardCard: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
    borderColor: CREST_LINE,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  denseBoardCardSelected: {
    borderColor: CREST_PARCHMENT,
    borderWidth: 2,
  },
  denseBoardGrid: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    flexWrap: 'wrap',
  },
  denseBoardHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 10,
    justifyContent: 'space-between',
  },
  denseBoardHeaderRight: {
    alignItems: 'flex-end',
    gap: 6,
  },
  denseBoardMeta: {
    color: CREST_SMOKE,
    fontSize: 11,
    lineHeight: 15,
    marginTop: 3,
  },
  denseBoardMetricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  denseBoardName: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 18,
    lineHeight: 20,
  },
  denseBoardPrimaryBlock: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: CREST_LINE,
    borderRadius: 14,
    borderWidth: 1,
    flex: 1,
    minWidth: 0,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  denseBoardPrimaryBlockFinished: {
    backgroundColor: FINISH_HIGHLIGHT_SOFT,
    borderColor: FINISH_HIGHLIGHT,
    borderWidth: 2,
  },
  denseBoardPrimaryLabel: {
    color: CREST_SMOKE,
    fontSize: 10,
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  denseBoardPrimaryRow: {
    flexDirection: 'row',
    gap: 8,
  },
  denseBoardPrimaryValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 15,
    marginTop: 4,
  },
  denseBoardTargetCopy: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    lineHeight: 15,
  },
  denseBoardSignalStale: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    lineHeight: 15,
  },
  denseBoardTitleBlock: {
    flex: 1,
  },
  denseMetricLabel: {
    color: CREST_SMOKE,
    fontSize: 10,
    textTransform: 'uppercase',
  },
  denseMetricPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: CREST_LINE,
    borderRadius: 12,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 84,
    paddingHorizontal: 10,
    paddingVertical: 8,
  },
  denseMetricValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 13,
    marginTop: 4,
  },
  connectButton: {
    backgroundColor: CREST_GREEN,
  },
  contentCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: 'rgba(255, 255, 255, 0.09)',
    borderRadius: 24,
    borderWidth: 1,
    padding: 16,
  },
  controlBlock: {
    flex: 1,
    gap: 12,
    minWidth: 220,
  },
  controlBlockTitle: {
    color: CREST_PARCHMENT,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  controlButton: {
    alignItems: 'center',
    backgroundColor: CREST_GREEN,
    borderRadius: 999,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 16,
    paddingVertical: 10,
  },
  controlButtonDanger: {
    backgroundColor: CREST_PARCHMENT,
  },
  controlButtonDisabled: {
    opacity: 0.42,
  },
  controlButtonGhost: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE,
    borderWidth: 1,
  },
  controlButtonLabel: {
    color: CREST_CHARCOAL,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  controlButtonLabelLight: {
    color: CREST_IVORY,
  },
  controlButtonSecondary: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  controlPanel: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
    borderColor: CREST_LINE_STRONG,
    borderRadius: 26,
    borderWidth: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
    padding: 18,
  },
  detailCard: {
    backgroundColor: 'rgba(19, 17, 20, 0.9)',
    borderColor: CREST_LINE,
    borderRadius: 24,
    borderWidth: 1,
    gap: 14,
    padding: 18,
  },
  detailCardSelected: {
    borderColor: CREST_PARCHMENT,
    borderWidth: 2,
  },
  detailFooter: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  detailFooterText: {
    color: CREST_PARCHMENT,
    flex: 1,
    fontSize: 12,
    lineHeight: 18,
  },
  detailHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  detailHeaderActions: {
    alignItems: 'flex-end',
    gap: 8,
  },
  detailHeaderText: {
    flex: 1,
    gap: 4,
  },
  detailList: {
    gap: 16,
  },
  detailMeta: {
    color: CREST_SMOKE,
    fontSize: 12,
    lineHeight: 18,
  },
  detailName: {
    color: CREST_IVORY,
    flex: 1,
    fontFamily: HEADING_FONT,
    fontSize: 28,
    lineHeight: 30,
  },
  detailTargetCopy: {
    color: CREST_PARCHMENT,
    fontSize: 13,
    lineHeight: 18,
  },
  detailTitleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  disconnectButton: {
    backgroundColor: CREST_PARCHMENT,
  },
  emptyBody: {
    color: CREST_PARCHMENT,
    fontSize: 14,
    lineHeight: 21,
    maxWidth: 680,
    textAlign: 'center',
  },
  emptyPanel: {
    alignItems: 'center',
    backgroundColor: 'rgba(19, 17, 20, 0.86)',
    borderColor: CREST_LINE,
    borderRadius: 24,
    borderStyle: 'dashed',
    borderWidth: 1,
    gap: 10,
    justifyContent: 'center',
    minHeight: 280,
    padding: 28,
  },
  emptyTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 28,
  },
  eyebrow: {
    color: CREST_GREEN,
    fontFamily: HEADING_FONT,
    fontSize: 18,
    letterSpacing: 1.2,
    textTransform: 'uppercase',
  },
  forgetButton: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE,
    borderWidth: 1,
  },
  hero: {
    gap: 16,
  },
  heroBrandCopy: {
    flex: 1,
    gap: 10,
  },
  heroBrandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 18,
  },
  heroCopy: {
    color: CREST_PARCHMENT,
    fontSize: 16,
    lineHeight: 23,
    maxWidth: 1020,
  },
  heroTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 38,
    lineHeight: 42,
    maxWidth: 980,
  },
  infoPill: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  infoPillText: {
    color: CREST_IVORY,
    fontSize: 12,
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  infoRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  compactLeaderboardList: {
    gap: 8,
  },
  compactLeaderboardTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 22,
  },
  leaderboardList: {
    gap: 8,
  },
  leaderboardMetric: {
    color: CREST_PARCHMENT,
    fontFamily: DISPLAY_FONT,
    fontSize: 13,
  },
  leaderboardName: {
    color: CREST_IVORY,
    fontSize: 13,
    fontWeight: '700',
  },
  leaderboardRank: {
    color: CREST_GREEN,
    fontFamily: DISPLAY_FONT,
    fontSize: 18,
    width: 26,
  },
  leaderboardRow: {
    alignItems: 'center',
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 16,
    flexDirection: 'row',
    gap: 10,
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  leaderboardSubline: {
    color: CREST_SMOKE,
    fontSize: 11,
    marginTop: 2,
  },
  leaderboardTextBlock: {
    flex: 1,
  },
  leaderCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    gap: 6,
    padding: 14,
  },
  leaderCardMetric: {
    color: CREST_PARCHMENT,
    fontFamily: DISPLAY_FONT,
    fontSize: 16,
  },
  leaderCardName: {
    color: CREST_IVORY,
    fontSize: 17,
    fontWeight: '800',
  },
  leaderCardSubline: {
    color: CREST_SMOKE,
    fontSize: 12,
    lineHeight: 18,
  },
  leaderCardTitle: {
    color: CREST_GREEN,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  metricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  metricLabel: {
    color: CREST_SMOKE,
    fontSize: 12,
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  metricStrip: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 14,
    flexGrow: 1,
    minWidth: 150,
    padding: 10,
  },
  metricStripFinished: {
    backgroundColor: FINISH_HIGHLIGHT_SOFT,
    borderColor: FINISH_HIGHLIGHT,
    borderWidth: 2,
  },
  metricStripLabel: {
    color: CREST_SMOKE,
    fontSize: 11,
    textTransform: 'uppercase',
  },
  metricStripValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 14,
    marginTop: 6,
  },
  metricTile: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderRadius: 18,
    flexGrow: 1,
    minWidth: 150,
    padding: 14,
  },
  metricTileFinished: {
    backgroundColor: FINISH_HIGHLIGHT_SOFT,
    borderColor: FINISH_HIGHLIGHT,
    borderWidth: 2,
  },
  metricTileFeatured: {
    flexGrow: 2,
    minWidth: 220,
  },
  metricTileCool: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  metricTileWarm: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  metricValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 24,
    marginTop: 8,
  },
  modalBackdrop: {
    backgroundColor: 'rgba(0, 0, 0, 0.58)',
    flex: 1,
  },
  modalCard: {
    backgroundColor: CREST_CHARCOAL,
    borderColor: CREST_LINE_STRONG,
    borderRadius: 28,
    borderWidth: 1,
    bottom: 18,
    left: 18,
    maxWidth: 980,
    padding: 18,
    position: 'absolute',
    right: 18,
    top: 18,
  },
  modalControls: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
    marginBottom: 16,
  },
  modalCopy: {
    color: CREST_PARCHMENT,
    fontSize: 13,
    lineHeight: 19,
    marginTop: 6,
    maxWidth: 680,
  },
  modalEyebrow: {
    color: CREST_GREEN,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 1,
    textTransform: 'uppercase',
  },
  modalHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 14,
    justifyContent: 'space-between',
    marginBottom: 18,
  },
  modalHeaderText: {
    flex: 1,
  },
  modalList: {
    gap: 12,
    paddingBottom: 8,
  },
  modalRoot: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  modalTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 30,
    lineHeight: 32,
    marginTop: 6,
  },
  noteBody: {
    color: CREST_PARCHMENT,
    fontSize: 14,
    lineHeight: 21,
  },
  noteCard: {
    backgroundColor: 'rgba(19, 17, 20, 0.88)',
    borderColor: CREST_LINE,
    borderRadius: 24,
    borderWidth: 1,
    gap: 12,
    padding: 18,
  },
  noteTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 24,
  },
  panelHint: {
    color: CREST_PARCHMENT,
    fontSize: 12,
    lineHeight: 18,
  },
  editModeCard: {
    backgroundColor: CREST_SOFT_GREEN,
    borderColor: CREST_LINE_STRONG,
    borderRadius: 20,
    borderWidth: 1,
    gap: 6,
    padding: 14,
  },
  editModeCopy: {
    color: CREST_IVORY,
    fontSize: 12,
    lineHeight: 18,
  },
  editModeSelectedCopy: {
    color: CREST_IVORY,
    fontSize: 12,
    fontWeight: '700',
    lineHeight: 18,
  },
  editModeTitle: {
    color: CREST_IVORY,
    fontSize: 15,
    fontWeight: '800',
  },
  phaseCard: {
    borderRadius: 18,
    padding: 14,
  },
  phaseCardNeutral: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  phaseCardRest: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  phaseCardWork: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  phaseClock: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 28,
  },
  phaseClockBlock: {
    alignItems: 'flex-end',
  },
  phaseLabel: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  phaseRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  phaseValue: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 28,
    marginTop: 4,
  },
  presenterColumn: {
    flex: 1,
    gap: 18,
    minWidth: 320,
  },
  presenterGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 18,
  },
  resetChip: {
    alignItems: 'center',
    backgroundColor: CREST_SOFT_PARCHMENT,
    borderColor: CREST_LINE,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  resetChipText: {
    color: CREST_IVORY,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
  },
  sessionConfigCard: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: CREST_LINE,
    borderRadius: 18,
    borderWidth: 1,
    gap: 12,
    marginTop: 12,
    padding: 14,
  },
  sessionConfigCopy: {
    color: CREST_SMOKE,
    fontSize: 12,
    lineHeight: 18,
  },
  sessionConfigRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  sessionConfigTitle: {
    color: CREST_IVORY,
    fontSize: 15,
    fontWeight: '800',
  },
  sessionField: {
    flex: 1,
    minWidth: 116,
  },
  sessionFieldCompact: {
    flexGrow: 0,
    flexShrink: 1,
    flexBasis: 116,
  },
  sessionFieldLabel: {
    color: CREST_SMOKE,
    fontSize: 11,
    fontWeight: '700',
    letterSpacing: 0.8,
    marginBottom: 8,
    textTransform: 'uppercase',
  },
  sessionFieldWide: {
    flexBasis: 170,
    minWidth: 150,
  },
  sessionInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: CREST_LINE,
    borderRadius: 14,
    borderWidth: 1,
    color: CREST_IVORY,
    fontSize: 15,
    minHeight: 46,
    paddingHorizontal: 14,
    width: '100%',
  },
  safeArea: {
    flex: 1,
  },
  scrollContent: {
    gap: 24,
    paddingBottom: 32,
    paddingHorizontal: 18,
    paddingTop: 12,
  },
  secondaryMetricGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  section: {
    gap: 12,
  },
  sectionHeader: {
    gap: 4,
  },
  sectionSubtitle: {
    color: CREST_PARCHMENT,
    fontSize: 14,
    lineHeight: 20,
  },
  sectionTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 32,
    lineHeight: 34,
  },
  sidebarCard: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
    borderColor: CREST_LINE,
    borderRadius: 22,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  sidebarCardCompact: {
    padding: 14,
  },
  sidebarAutoCopy: {
    color: CREST_GREEN,
    fontSize: 12,
    lineHeight: 18,
  },
  sidebarDetail: {
    color: CREST_PARCHMENT,
    fontSize: 13,
    lineHeight: 18,
  },
  sidebarEyebrow: {
    color: CREST_GREEN,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.9,
    textTransform: 'uppercase',
  },
  sidebarHeader: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
  },
  sidebarHeaderActions: {
    flexDirection: 'row',
    gap: 8,
  },
  sidebarMarkerButton: {
    alignItems: 'center',
    backgroundColor: CREST_GREEN,
    borderRadius: 14,
    justifyContent: 'center',
    minWidth: 66,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  sidebarMarkerButtonDisabled: {
    opacity: 0.55,
  },
  sidebarMarkerButtonText: {
    color: CREST_CHARCOAL,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  sidebarMarkerCard: {
    backgroundColor: CREST_SOFT_PARCHMENT,
    borderColor: CREST_LINE,
    borderRadius: 18,
    borderWidth: 1,
    gap: 10,
    padding: 12,
  },
  sidebarMarkerInput: {
    backgroundColor: 'rgba(10, 11, 13, 0.72)',
    borderColor: CREST_LINE,
    borderRadius: 14,
    borderWidth: 1,
    color: CREST_IVORY,
    flex: 1,
    fontSize: 16,
    minHeight: 48,
    paddingHorizontal: 14,
  },
  sidebarMarkerInputDisabled: {
    opacity: 0.7,
  },
  sidebarMarkerLabel: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.7,
    textTransform: 'uppercase',
  },
  sidebarMarkerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 10,
  },
  sidebarResetButton: {
    backgroundColor: CREST_SOFT_GREEN,
    borderRadius: 999,
    paddingHorizontal: 12,
    paddingVertical: 8,
  },
  sidebarResetText: {
    color: CREST_IVORY,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  sidebarTitle: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 26,
  },
  stageLayout: {
    gap: 16,
  },
  stageLayoutSplit: {
    flexDirection: 'row',
  },
  stageLayoutStack: {
    flexDirection: 'column',
  },
  stageMain: {
    flex: 1,
    minWidth: 0,
  },
  stageRail: {
    gap: 14,
    width: 330,
  },
  stageRailStack: {
    width: '100%',
  },
  stateLine: {
    color: CREST_PARCHMENT,
    fontSize: 12,
    lineHeight: 18,
  },
  statusChip: {
    alignItems: 'center',
    borderRadius: 999,
    minHeight: 28,
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  statusChipBusy: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  statusChipConnected: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  statusChipError: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  statusChipIdle: {
    backgroundColor: 'rgba(255, 255, 255, 0.06)',
  },
  statusChipText: {
    color: CREST_IVORY,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  summaryLabel: {
    color: CREST_PARCHMENT,
    fontSize: 13,
    letterSpacing: 0.8,
    marginTop: 4,
    textTransform: 'uppercase',
  },
  summaryRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 12,
  },
  summaryTile: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE,
    borderRadius: 18,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 130,
    paddingHorizontal: 12,
    paddingVertical: 14,
  },
  summaryValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 28,
  },
  targetBadge: {
    alignItems: 'center',
    borderRadius: 999,
    justifyContent: 'center',
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  targetBadgeCompact: {
    paddingHorizontal: 8,
    paddingVertical: 4,
  },
  targetBadgeDanger: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  targetBadgeMuted: {
    backgroundColor: 'rgba(255, 255, 255, 0.08)',
  },
  targetBadgeSuccess: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  targetBadgeText: {
    color: CREST_IVORY,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.5,
  },
  targetBadgeWarning: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  targetSurfaceDanger: {
    borderColor: CREST_LINE_STRONG,
  },
  targetSurfaceMuted: {
    borderColor: CREST_LINE,
  },
  targetSurfaceSuccess: {
    borderColor: CREST_LINE_STRONG,
  },
  targetSurfaceWarning: {
    borderColor: CREST_LINE_STRONG,
  },
  toggleRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  crestBanner: {
    alignItems: 'center',
    backgroundColor: CREST_IVORY,
    borderColor: CREST_CHARCOAL,
    borderRadius: 999,
    borderWidth: 2,
    justifyContent: 'center',
    marginTop: 6,
    paddingHorizontal: 10,
    paddingVertical: 6,
  },
  crestBannerText: {
    color: CREST_CHARCOAL,
    fontFamily: HEADING_FONT,
    fontSize: 11,
    letterSpacing: 0.5,
  },
  crestBannerTextCompact: {
    fontSize: 8,
  },
  crestCrossHorizontal: {
    backgroundColor: CREST_IVORY,
    left: 0,
    position: 'absolute',
    top: '42%',
    width: '100%',
  },
  crestCrossVertical: {
    backgroundColor: CREST_IVORY,
    height: '100%',
    left: '42%',
    position: 'absolute',
    top: 0,
  },
  crestQuadrant: {
    backgroundColor: CREST_GREEN,
    position: 'absolute',
  },
  crestQuadrantBottomLeft: {
    bottom: 8,
    left: 6,
    right: '56%',
    top: '56%',
  },
  crestQuadrantBottomRight: {
    bottom: 8,
    left: '56%',
    right: 6,
    top: '56%',
  },
  crestQuadrantTopLeft: {
    left: 6,
    right: '56%',
    top: 6,
    bottom: '56%',
  },
  crestQuadrantTopRight: {
    left: '56%',
    right: 6,
    top: 6,
    bottom: '56%',
  },
  crestShield: {
    backgroundColor: CREST_CHARCOAL,
    borderColor: CREST_IVORY,
    borderTopLeftRadius: 18,
    borderTopRightRadius: 18,
    borderWidth: 3,
    overflow: 'hidden',
  },
  crestTip: {
    backgroundColor: 'transparent',
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderTopColor: CREST_CHARCOAL,
    marginTop: -2,
  },
  crestWrap: {
    alignItems: 'center',
  },
  layoutToggle: {
    alignItems: 'center',
    backgroundColor: CREST_SOFT_PARCHMENT,
    borderColor: CREST_LINE,
    borderRadius: 999,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 42,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  layoutToggleActive: {
    backgroundColor: CREST_GREEN,
    borderColor: CREST_GREEN,
  },
  layoutToggleText: {
    color: CREST_IVORY,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.4,
    textTransform: 'uppercase',
  },
  layoutToggleTextActive: {
    color: CREST_IVORY,
  },
  tvFooter: {
    gap: 10,
  },
  tvBrandRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 12,
  },
  tvFooterPills: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 8,
  },
  tvFooterText: {
    color: CREST_PARCHMENT,
    fontSize: 13,
    lineHeight: 18,
  },
  tvHeaderRight: {
    alignItems: 'flex-end',
    gap: 10,
  },
  viewToggle: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE,
    borderRadius: 999,
    borderWidth: 1,
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  viewToggleActive: {
    backgroundColor: CREST_GREEN,
    borderColor: CREST_GREEN,
  },
  viewToggleDisabled: {
    opacity: 0.45,
  },
  viewToggleText: {
    color: CREST_IVORY,
    fontSize: 12,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  viewToggleTextActive: {
    color: CREST_IVORY,
  },
  swapButton: {
    alignItems: 'center',
    backgroundColor: CREST_SOFT_PARCHMENT,
    borderColor: CREST_LINE,
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    minWidth: 76,
    paddingHorizontal: 10,
    paddingVertical: 7,
  },
  swapButtonActive: {
    backgroundColor: CREST_GREEN,
    borderColor: CREST_GREEN,
  },
  swapButtonText: {
    color: CREST_IVORY,
    fontSize: 10,
    fontWeight: '800',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
  },
  swapButtonTextActive: {
    color: CREST_IVORY,
  },
  wallCard: {
    backgroundColor: 'rgba(19, 17, 20, 0.92)',
    borderColor: CREST_LINE,
    borderRadius: 24,
    borderWidth: 1,
    gap: 12,
    padding: 16,
  },
  wallCardCompact: {
    borderRadius: 20,
    gap: 10,
    padding: 12,
  },
  wallCardDense: {
    borderRadius: 18,
    gap: 8,
    padding: 10,
  },
  wallCardHeader: {
    alignItems: 'flex-start',
    flexDirection: 'row',
    gap: 12,
    justifyContent: 'space-between',
  },
  wallCardHeaderCorner: {
    alignItems: 'flex-end',
    gap: 8,
  },
  wallCardHeaderText: {
    flex: 1,
  },
  wallCardMeta: {
    color: CREST_SMOKE,
    fontSize: 12,
    marginTop: 4,
  },
  wallCardName: {
    color: CREST_IVORY,
    fontFamily: HEADING_FONT,
    fontSize: 22,
    lineHeight: 24,
  },
  wallCardNameCompact: {
    fontSize: 19,
    lineHeight: 21,
  },
  wallCardNameDense: {
    fontSize: 16,
    lineHeight: 18,
  },
  wallCardPlaceholder: {
    borderStyle: 'dashed',
  },
  wallCardSelected: {
    borderColor: CREST_PARCHMENT,
    borderWidth: 2,
  },
  wallGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 14,
  },
  wallWidgetGrid: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: 10,
  },
  wallWidgetLabel: {
    color: CREST_SMOKE,
    fontSize: 11,
    textTransform: 'uppercase',
  },
  wallWidgetLabelDense: {
    fontSize: 10,
  },
  wallWidgetTile: {
    backgroundColor: 'rgba(255, 255, 255, 0.04)',
    borderColor: CREST_LINE,
    borderRadius: 16,
    borderWidth: 1,
    flexGrow: 1,
    minWidth: 104,
    padding: 12,
  },
  wallWidgetTileFinished: {
    backgroundColor: FINISH_HIGHLIGHT_SOFT,
    borderColor: FINISH_HIGHLIGHT,
    borderWidth: 2,
  },
  wallWidgetTileCompact: {
    minWidth: 92,
    padding: 10,
  },
  wallWidgetTileDense: {
    borderRadius: 12,
    minWidth: 74,
    padding: 8,
  },
  wallWidgetTileCool: {
    backgroundColor: CREST_SOFT_GREEN,
  },
  wallWidgetTileFeatured: {
    flexGrow: 2,
    minWidth: 190,
  },
  wallWidgetTileFeaturedCompact: {
    minWidth: 132,
  },
  wallWidgetTileFeaturedDense: {
    minWidth: 94,
  },
  wallWidgetTileWarm: {
    backgroundColor: CREST_SOFT_PARCHMENT,
  },
  wallWidgetValue: {
    color: CREST_IVORY,
    fontFamily: DISPLAY_FONT,
    fontSize: 16,
    marginTop: 8,
  },
  wallWidgetValueCompact: {
    fontSize: 15,
    marginTop: 6,
  },
  wallWidgetValueDense: {
    fontSize: 13,
    marginTop: 4,
  },
  wallWidgetValueFeatured: {
    fontSize: 24,
  },
  wallWidgetValueFeaturedCompact: {
    fontSize: 20,
  },
  wallWidgetValueFeaturedDense: {
    fontSize: 17,
  },
  wallPlaceholderBody: {
    backgroundColor: 'rgba(255, 255, 255, 0.03)',
    borderColor: CREST_LINE,
    borderRadius: 16,
    borderStyle: 'dashed',
    borderWidth: 1,
    gap: 6,
    padding: 12,
  },
  wallPlaceholderLabel: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    fontWeight: '800',
    letterSpacing: 0.6,
    textTransform: 'uppercase',
  },
  wallPlaceholderCopy: {
    color: CREST_PARCHMENT,
    fontSize: 12,
    lineHeight: 16,
  },
  wallTargetCopy: {
    color: CREST_PARCHMENT,
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
  },
  wallTargetCopyDense: {
    fontSize: 11,
    lineHeight: 14,
  },
  wallSignalStale: {
    color: CREST_PARCHMENT,
    fontSize: 11,
    lineHeight: 15,
  },
  wallTargetRow: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 8,
  },
  renameHint: {
    color: CREST_GREEN,
    fontSize: 10,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginTop: 4,
    textTransform: 'uppercase',
  },
  renameInput: {
    backgroundColor: 'rgba(255, 255, 255, 0.05)',
    borderColor: CREST_LINE_STRONG,
    borderRadius: 18,
    borderWidth: 1,
    color: CREST_IVORY,
    fontSize: 18,
    marginBottom: 18,
    marginTop: 14,
    minHeight: 54,
    paddingHorizontal: 16,
  },
  renameInputCompact: {
    marginBottom: 10,
    marginTop: 10,
  },
  renameModalCard: {
    bottom: 'auto',
    left: '50%',
    marginLeft: -220,
    maxWidth: 440,
    right: 'auto',
    top: '18%',
    width: 440,
  },
  renamableTitle: {
    alignSelf: 'flex-start',
  },
});
