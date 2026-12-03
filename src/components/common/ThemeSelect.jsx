import { useApp } from '../../context/AppContext';
import { THEME_OPTIONS } from '../../lib/theme';

export default function ThemeSelect() {
  const { settings, updateSetting } = useApp();
  return (
    <select
      className="select"
      value={settings.theme}
      onChange={(e) => updateSetting({ theme: e.target.value })}
      aria-label="Theme"
    >
      {THEME_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
    </select>
  );
}
