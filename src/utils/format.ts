type ClockOptions = {
  showTenths?: boolean;
};

const DEFAULT_CLOCK_OPTIONS: ClockOptions = {
  showTenths: true,
};

export function formatClock(value?: number | null, options: ClockOptions = DEFAULT_CLOCK_OPTIONS) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  const showTenths = options.showTenths ?? true;
  const totalTenths = Math.max(0, Math.round(value * 10));
  const totalSeconds = Math.floor(totalTenths / 10);
  const tenths = totalTenths % 10;
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = totalSeconds % 60;

  if (hours > 0) {
    return `${hours}:${minutes.toString().padStart(2, '0')}:${seconds
      .toString()
      .padStart(2, '0')}${showTenths ? `.${tenths}` : ''}`;
  }

  return `${minutes}:${seconds.toString().padStart(2, '0')}${showTenths ? `.${tenths}` : ''}`;
}

export function formatDistance(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  return `${value.toLocaleString(undefined, {
    maximumFractionDigits: value < 1000 && !Number.isInteger(value) ? 1 : 0,
  })} m`;
}

export function formatPace(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  return `${formatClock(value)}/500m`;
}

export function formatHeartRate(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  return `${value.toLocaleString()} bpm`;
}

export function formatPercent(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  return `${Math.round(value)}%`;
}

export function formatPlainNumber(value?: number | null, unit?: string, maximumFractionDigits = 0) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  const formattedValue = value.toLocaleString(undefined, {
    maximumFractionDigits,
    minimumFractionDigits: maximumFractionDigits > 0 ? maximumFractionDigits : 0,
  });

  return unit ? `${formattedValue} ${unit}` : formattedValue;
}

export function formatTarget(value?: number | null, type?: number | null) {
  if (value == null || type == null || !Number.isFinite(value)) {
    return '--';
  }

  switch (type) {
    case 0:
      return formatClock(value / 100);
    case 0x40:
      return formatPlainNumber(value, 'cal');
    case 0x80:
      return formatPlainNumber(value, 'm');
    case 0xc0:
      return formatPlainNumber(value, 'watt-min');
    default:
      return `${value} (type ${type})`;
  }
}

export function formatTimestamp(timestamp?: number | null) {
  if (timestamp == null) {
    return '--';
  }

  return new Date(timestamp).toLocaleTimeString([], {
    hour: 'numeric',
    minute: '2-digit',
    second: '2-digit',
  });
}

export function formatRssi(value?: number | null) {
  if (value == null || !Number.isFinite(value)) {
    return '--';
  }

  return `${Math.round(value)} dBm`;
}
