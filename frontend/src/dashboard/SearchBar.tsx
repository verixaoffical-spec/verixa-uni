// The search box above a list, and the rule for what it finds: every typed word must appear in one of the fields.
import { icons } from './icons';

interface Props {
  label: string;
  placeholder: string;
  value: string;
  onChange: (value: string) => void;
}

export default function SearchBar({ label, placeholder, value, onChange }: Props) {
  return (
    <div className="search">
      {icons.evidence}
      <input type="search" aria-label={label} placeholder={placeholder} value={value} maxLength={100} autoComplete="off"
             spellCheck={false} onChange={e => onChange(e.target.value)} />
    </div>
  );
}

export function found(query: string, ...fields: (string | null | undefined)[]): boolean {
  const text = fields.filter(Boolean).join(' ').toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every(word => text.includes(word));
}
