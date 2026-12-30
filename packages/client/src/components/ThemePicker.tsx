import { CORA_COLORS, DEFAULT_CORA_COLOR, DEFAULT_SCHEME, SCHEMES, isCoraColor } from '@cora/shared';
import { useBrain } from '../state/store';
import { Icon } from './Icon';
import './themePicker.css';

/** Cora's colour: the named ones, or any colour of your own (the last swatch opens the system's picker). */
export function CoraColourPicker() {
  const color = (useBrain((s) => s.prefs.coraColor) ?? DEFAULT_CORA_COLOR).toLowerCase();
  const set = (c: string) => isCoraColor(c) && useBrain.getState().setPrefs({ coraColor: c.toLowerCase() });
  const own = !CORA_COLORS.some(([c]) => c === color);
  return (
    <span className="cora-swatches">
      {CORA_COLORS.map(([c, name]) => (
        <button key={c} className={`swatch${color === c ? ' on' : ''}`} style={{ ['--sc' as string]: c } as React.CSSProperties} title={name} aria-label={name} aria-pressed={color === c} onClick={() => set(c)} />
      ))}
      <label className={`swatch own${own ? ' on' : ''}`} style={{ ['--sc' as string]: own ? color : 'transparent' } as React.CSSProperties} title="A colour of your own">
        {own ? null : <Icon name="Pipette" size={11} />}
        <input type="color" value={color} aria-label="A colour of your own" onChange={(e) => set(e.target.value)} />
      </label>
    </span>
  );
}

/**
 * The scheme: the surfaces everything sits on, each shown as a small picture of itself. A scheme leaves Cora's colour
 * alone; "with its colour" under the chosen one takes the colour it was drawn with as well.
 */
export function SchemePicker() {
  const scheme = useBrain((s) => s.prefs.scheme) ?? DEFAULT_SCHEME;
  const color = (useBrain((s) => s.prefs.coraColor) ?? DEFAULT_CORA_COLOR).toLowerCase();
  const set = useBrain((s) => s.setPrefs);
  return (
    <div className="scheme-grid" role="radiogroup" aria-label="Scheme">
      {SCHEMES.map((s) => {
        const on = s.id === scheme;
        return (
          <div key={s.id} className={`scheme${on ? ' on' : ''}`}>
            <button role="radio" aria-checked={on} className="scheme-pick" title={s.note} onClick={() => set({ scheme: s.id })}>
              <span className="scheme-pic" style={{ background: s.surfaces[0] }}>
                <i style={{ background: s.surfaces[1] }} />
                <span style={{ background: s.surfaces[2] }}>
                  <b style={{ background: s.surfaces[3] }} />
                  <u style={{ background: color }} />
                </span>
              </span>
              <span className="scheme-nm">{s.name}</span>
              <span className="scheme-note">{s.note}</span>
            </button>
            {on && s.pairs !== color ? (
              <button className="scheme-pair" title="Take the colour this scheme was drawn with" onClick={() => set({ coraColor: s.pairs })}>
                <i style={{ background: s.pairs }} /> With its colour
              </button>
            ) : null}
          </div>
        );
      })}
    </div>
  );
}
