/**
 * Compact social counts: 980 → "980", 4210 → "4.2k", 1_250_000 → "1.3M".
 * One decimal at most; trailing ".0" is dropped (12000 → "12k").
 */
export function formatCompactCount(value: number): string {
  if (!Number.isFinite(value)) {
    return '0';
  }

  const abs = Math.abs(value);
  const sign = value < 0 ? '-' : '';

  if (abs < 1000) {
    return `${sign}${Math.round(abs)}`;
  }

  const units: Array<[number, string]> = [
    [1_000_000_000, 'B'],
    [1_000_000, 'M'],
    [1_000, 'k'],
  ];

  for (let index = 0; index < units.length; index += 1) {
    const [threshold, suffix] = units[index]!;
    if (abs >= threshold) {
      const scaled = Math.round((abs / threshold) * 10) / 10;
      // 999_950 rounds to "1000k" — promote to the next unit instead ("1M").
      if (scaled >= 1000 && index > 0) {
        return `${sign}1${units[index - 1]![1]}`;
      }
      const text = scaled % 1 === 0 ? scaled.toFixed(0) : scaled.toFixed(1);
      return `${sign}${text}${suffix}`;
    }
  }

  return `${sign}${abs}`;
}

/**
 * Signed relative change between two numbers, e.g. 0.61 → 0.78 = "+27.9%".
 * Returns null when the change cannot be computed (non-numeric or zero baseline).
 */
export function formatRelativeChange(before: number, after: number): string | null {
  if (!Number.isFinite(before) || !Number.isFinite(after) || before === 0) {
    return null;
  }

  const percent = ((after - before) / Math.abs(before)) * 100;
  const rounded = Math.round(percent * 10) / 10;
  const sign = rounded > 0 ? '+' : rounded < 0 ? '−' : '±';
  return `${sign}${Math.abs(rounded).toFixed(1)}%`;
}
