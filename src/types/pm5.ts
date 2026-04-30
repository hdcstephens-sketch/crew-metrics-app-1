export type BluetoothState =
  | 'poweredOn'
  | 'poweredOff'
  | 'unauthorized'
  | 'unsupported'
  | 'resetting'
  | 'unknown';

export type MonitorConnectionState =
  | 'discovered'
  | 'connecting'
  | 'connected'
  | 'disconnecting'
  | 'disconnected'
  | 'error';

export type Pm5Metrics = {
  averageDriveForcePounds?: number;
  averagePaceSecondsPer500m?: number;
  averagePowerWatts?: number;
  batteryPercent?: number;
  currentPaceSecondsPer500m?: number;
  distanceMeters?: number;
  dragFactor?: number;
  driveLengthMeters?: number;
  driveTimeSeconds?: number;
  elapsedTimeSeconds?: number;
  ergMachineType?: number;
  gameId?: number;
  gameScore?: number;
  heartRate?: number | null;
  intervalCount?: number;
  intervalType?: number;
  lastErrorCode?: number;
  lastSplitDistanceMeters?: number;
  lastSplitTimeSeconds?: number;
  operationalState?: number;
  peakDriveForcePounds?: number;
  recoveryTimeSeconds?: number;
  restDistanceMeters?: number;
  restTimeSeconds?: number;
  rowingState?: number;
  screenNumber?: number;
  speedMetersPerSecond?: number;
  splitAverageCaloriesPerHour?: number;
  splitIntervalDistanceMeters?: number;
  splitIntervalNumber?: number;
  splitIntervalTimeSeconds?: number;
  splitIntervalType?: number;
  splitAveragePaceSecondsPer500m?: number;
  splitAveragePowerWatts?: number;
  splitWattMinutes?: number;
  strokeCount?: number;
  strokeDistanceMeters?: number;
  strokeRate?: number;
  strokeState?: number;
  totalCalories?: number;
  totalWattMinutes?: number;
  totalWorkDistanceMeters?: number;
  updatedAt?: number;
  workPerStrokeJoules?: number;
  workoutDurationType?: number;
  workoutDurationValue?: number;
  workoutState?: number;
  workoutType?: number;
  workoutVerificationState?: number;
};

export type MonitorEntry = {
  connectionState: MonitorConnectionState;
  id: string;
  isSaved: boolean;
  lastError?: string;
  lastSeenAt?: number;
  metrics: Pm5Metrics;
  name: string;
  rssi?: number | null;
};
