import { useCountUp } from '../../hooks/useCountUp';
import { formatNumber } from '../../lib/format';

/** Renders a number that counts up from 0 on mount. Non-numbers render as-is. */
export default function CountUp({ value, format = formatNumber, duration, delay }) {
  const current = useCountUp(value, { duration, delay });
  return typeof current === 'number' ? format(current) : current;
}
