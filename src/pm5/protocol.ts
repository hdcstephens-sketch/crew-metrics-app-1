import type { Pm5Metrics } from '../types/pm5';
import { decodeBase64, readUInt16LE, readUInt24LE } from '../utils/bytes';

const BASE_UUID_SUFFIX = '-43e5-11e4-916c-0800200c9a66';

const pm5Uuid = (shortId: string) => `ce06${shortId.toLowerCase()}${BASE_UUID_SUFFIX}`;

export const PM5_NAME_PREFIX = 'PM5';
export const PM5_NOTIFICATION_SAMPLE_RATE = 2;

export const ROWING_SERVICE_UUID = pm5Uuid('0030');
export const ROWING_GENERAL_STATUS_UUID = pm5Uuid('0031');
export const ROWING_ADDITIONAL_STATUS_1_UUID = pm5Uuid('0032');
export const ROWING_ADDITIONAL_STATUS_2_UUID = pm5Uuid('0033');
export const ROWING_SAMPLE_RATE_UUID = pm5Uuid('0034');
export const ROWING_STROKE_DATA_UUID = pm5Uuid('0035');
export const ROWING_SPLIT_INTERVAL_DATA_UUID = pm5Uuid('0037');
export const ROWING_ADDITIONAL_STATUS_3_UUID = pm5Uuid('003e');

export const WORKOUT_TYPE_LABELS: Record<number, string> = {
  0: 'Just row',
  1: 'Just row splits',
  2: 'Fixed distance',
  3: 'Fixed distance splits',
  4: 'Fixed time',
  5: 'Fixed time splits',
  6: 'Time interval',
  7: 'Distance interval',
  8: 'Variable interval',
  9: 'Variable rest interval',
  10: 'Fixed calorie',
  11: 'Fixed watt-minute',
  12: 'Calorie interval',
  13: 'Watt-minute interval',
};

export const WORKOUT_STATE_LABELS: Record<number, string> = {
  0: 'Wait',
  1: 'Row',
  2: 'Pause',
  3: 'Rest',
  4: 'Work time',
  5: 'Work distance',
  6: 'Rest to time',
  7: 'Rest to distance',
  8: 'Time to rest',
  9: 'Distance to rest',
  10: 'Finished',
  11: 'Terminate',
  12: 'Logged',
  13: 'Rearm',
};

export const ROWING_STATE_LABELS: Record<number, string> = {
  0: 'Inactive',
  1: 'Active',
};

export const STROKE_STATE_LABELS: Record<number, string> = {
  0: 'Wheel wait',
  1: 'Catch',
  2: 'Drive',
  3: 'Finish',
  4: 'Recovery',
};

export const OPERATIONAL_STATE_LABELS: Record<number, string> = {
  0: 'Reset',
  1: 'Ready',
  2: 'Workout',
  3: 'Warm-up',
  4: 'Race',
  5: 'Power-off',
  6: 'Pause',
  7: 'Bootloader',
  8: 'Ship mode',
  9: 'Idle charge',
  10: 'Idle',
  11: 'Factory test',
  12: 'FW update',
  13: 'Drag factor',
  100: 'DF calibration',
};

type Decoder = (bytes: Uint8Array) => Partial<Pm5Metrics> | null;

const DECODERS: Record<string, Decoder> = {
  [ROWING_GENERAL_STATUS_UUID]: decodeGeneralStatus,
  [ROWING_ADDITIONAL_STATUS_1_UUID]: decodeAdditionalStatus1,
  [ROWING_ADDITIONAL_STATUS_2_UUID]: decodeAdditionalStatus2,
  [ROWING_STROKE_DATA_UUID]: decodeStrokeData,
  [ROWING_SPLIT_INTERVAL_DATA_UUID]: decodeSplitIntervalData,
  [ROWING_ADDITIONAL_STATUS_3_UUID]: decodeAdditionalStatus3,
};

export const MONITORED_CHARACTERISTICS = [
  { uuid: ROWING_GENERAL_STATUS_UUID, label: 'General status' },
  { uuid: ROWING_ADDITIONAL_STATUS_1_UUID, label: 'Additional status 1' },
  { uuid: ROWING_ADDITIONAL_STATUS_2_UUID, label: 'Additional status 2' },
  { uuid: ROWING_STROKE_DATA_UUID, label: 'Stroke data' },
  { uuid: ROWING_SPLIT_INTERVAL_DATA_UUID, label: 'Split interval data' },
  { uuid: ROWING_ADDITIONAL_STATUS_3_UUID, label: 'Additional status 3' },
] as const;

export function decodePm5Notification(characteristicUuid: string, value: string) {
  return decodePm5NotificationBytes(characteristicUuid, decodeBase64(value));
}

export function decodePm5NotificationBytes(characteristicUuid: string, bytes: Uint8Array) {
  const decoder = DECODERS[normalizeUuid(characteristicUuid)];

  if (!decoder) {
    return null;
  }

  return decoder(bytes);
}

export function normalizeUuid(uuid: string) {
  return uuid.toLowerCase();
}

export function isPm5Name(name: string | null | undefined) {
  return (name ?? '').trim().toLowerCase().startsWith(PM5_NAME_PREFIX.toLowerCase());
}

export function hasPm5RowingService(serviceUUIDs: readonly string[] | null | undefined) {
  return (serviceUUIDs ?? []).some(
    (serviceUuid) => normalizeUuid(serviceUuid) === normalizeUuid(ROWING_SERVICE_UUID),
  );
}

function decodeGeneralStatus(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 19) {
    return null;
  }

  return {
    distanceMeters: readUInt24LE(bytes, 3) / 10,
    dragFactor: bytes[18],
    elapsedTimeSeconds: readUInt24LE(bytes, 0) / 100,
    intervalType: bytes[7],
    rowingState: bytes[9],
    strokeState: bytes[10],
    totalWorkDistanceMeters: readUInt24LE(bytes, 11),
    workoutDurationType: bytes[17],
    workoutDurationValue: readUInt24LE(bytes, 14),
    workoutState: bytes[8],
    workoutType: bytes[6],
  };
}

function decodeAdditionalStatus1(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 17) {
    return null;
  }

  return {
    averagePaceSecondsPer500m: readUInt16LE(bytes, 9) / 100,
    currentPaceSecondsPer500m: readUInt16LE(bytes, 7) / 100,
    elapsedTimeSeconds: readUInt24LE(bytes, 0) / 100,
    ergMachineType: bytes[16],
    heartRate: bytes[6] === 255 ? null : bytes[6],
    restDistanceMeters: readUInt16LE(bytes, 11),
    restTimeSeconds: readUInt24LE(bytes, 13) / 100,
    speedMetersPerSecond: readUInt16LE(bytes, 3) / 1000,
    strokeRate: bytes[5],
  };
}

function decodeAdditionalStatus2(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 20) {
    return null;
  }

  return {
    averagePowerWatts: readUInt16LE(bytes, 4),
    elapsedTimeSeconds: readUInt24LE(bytes, 0) / 100,
    intervalCount: bytes[3],
    lastSplitDistanceMeters: readUInt24LE(bytes, 17),
    lastSplitTimeSeconds: readUInt24LE(bytes, 14) / 10,
    splitAverageCaloriesPerHour: readUInt16LE(bytes, 12),
    splitAveragePaceSecondsPer500m: readUInt16LE(bytes, 8) / 100,
    splitAveragePowerWatts: readUInt16LE(bytes, 10),
    totalCalories: readUInt16LE(bytes, 6),
  };
}

function decodeStrokeData(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 20) {
    return null;
  }

  return {
    averageDriveForcePounds: readUInt16LE(bytes, 14) / 10,
    distanceMeters: readUInt24LE(bytes, 3) / 10,
    driveLengthMeters: bytes[6] / 100,
    driveTimeSeconds: bytes[7] / 100,
    elapsedTimeSeconds: readUInt24LE(bytes, 0) / 100,
    peakDriveForcePounds: readUInt16LE(bytes, 12) / 10,
    recoveryTimeSeconds: readUInt16LE(bytes, 8) / 100,
    strokeCount: readUInt16LE(bytes, 18),
    strokeDistanceMeters: readUInt16LE(bytes, 10) / 100,
    workPerStrokeJoules: readUInt16LE(bytes, 16) / 10,
  };
}

function decodeSplitIntervalData(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 18) {
    return null;
  }

  return {
    elapsedTimeSeconds: readUInt24LE(bytes, 0) / 100,
    splitIntervalDistanceMeters: readUInt24LE(bytes, 9),
    splitIntervalNumber: bytes[17],
    splitIntervalTimeSeconds: readUInt24LE(bytes, 6) / 10,
    splitIntervalType: bytes[16],
  };
}

function decodeAdditionalStatus3(bytes: Uint8Array): Partial<Pm5Metrics> | null {
  if (bytes.length < 19) {
    return null;
  }

  return {
    batteryPercent: bytes[12],
    gameId: bytes[9],
    gameScore: readUInt16LE(bytes, 10),
    lastErrorCode: readUInt16LE(bytes, 4),
    operationalState: bytes[0],
    screenNumber: readUInt16LE(bytes, 2),
    splitWattMinutes: readUInt24LE(bytes, 16),
    totalWattMinutes: readUInt24LE(bytes, 13),
    workoutVerificationState: bytes[1],
  };
}
