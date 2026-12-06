/** UI overlay (PRD §8, TDD §14). Reads signals; calls uiActions for mouse input. */
import { useEffect, useRef, useState } from 'preact/hooks';
import { store, uiActions, type HudPlayer, type Menu } from './store';
import { formatLabel } from '../config/text';
import { PLAYER_LOOKS, type ColorId } from '../config/palette';
import { CHARACTERS, type CharacterId } from '../config/characters';
import type { ItemId } from '../config/balance';
import { ITEM_NAMES } from '../config/balance';
import { actionKey, deviceKeys, deviceLabel, type KbAction } from '../core/InputManager';

const ITEM_ICON: Record<ItemId, string> = {
  double_die: 'Numbers_2',
  thunder_dash: 'Thunder',
  key: 'Key',
  gem_warp: 'Gem_Pink',
  star_compass: 'Star_Outline',
};

const act = (name: string, ...args: unknown[]) => (uiActions[name] as ((...a: unknown[]) => void) | undefined)?.(...args);

function Icon({ id, size = 28 }: { id: string; size?: number }) {
  const url = store.icons.value[id];
  if (!url) return <span class="icon-fallback" style={{ width: size, height: size }} />;
  return <img class="icon" src={url} width={size} height={size} alt="" draggable={false} />;
}

/** Number that rolls towards its target over ~0.4 s (TDD §14.1). */
function Rolling({ value }: { value: number }) {
  const [shown, setShown] = useState(value);
  const ref = useRef(value);
  useEffect(() => {
    const from = ref.current;
    if (from === value) return;
    const t0 = performance.now();
    let raf = 0;
    const tick = () => {
      const k = Math.min(1, (performance.now() - t0) / 400);
      const v = Math.round(from + (value - from) * k);
      ref.current = v;
      setShown(v);
      if (k < 1) raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value]);
  return <span>{shown}</span>;
}

// ---------------------------------------------------------------------------- loading / title

function Loading() {
  const l = store.loading.value;
  if (!l) return null;
  return (
    <div class="loading">
      <div class="logo small">Party Isles</div>
      <div class="bar">
        <div style={{ width: `${Math.round(l.progress * 100)}%` }} />
      </div>
      <div class="label">{l.label}</div>
    </div>
  );
}

function Title() {
  return (
    <div class="title-screen">
      <div class="logo">
        Ilhas <span>da Festa</span>
      </div>
      <div class="tagline">Uma festa de tabuleiro para 1 a 8 jogadores</div>
    </div>
  );
}

// ---------------------------------------------------------------------------- setup

const DIFF_LABEL = { easy: 'Fácil', normal: 'Normal', hard: 'Difícil' } as const;

/** Player name, typed in place (click it, or press C on your card). */
function NameField({ i, name }: { i: number; name: string }) {
  const ref = useRef<HTMLInputElement>(null);
  const editing = store.setupEditName.value === i;
  useEffect(() => {
    if (editing && ref.current && document.activeElement !== ref.current) {
      ref.current.focus();
      ref.current.select();
    }
  }, [editing]);
  return (
    <input
      ref={ref}
      class={`slot-name${editing ? ' editing' : ''}`}
      value={name}
      maxLength={12}
      spellcheck={false}
      title="Clique para digitar seu nome"
      onFocus={() => (store.setupEditName.value = i)}
      onInput={(e) => act('setupName', i, (e.currentTarget as HTMLInputElement).value)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === 'Escape' || e.key === 'Tab') {
          e.preventDefault();
          (e.currentTarget as HTMLInputElement).blur();
        }
      }}
      onBlur={() => act('setupNameDone', i)}
    />
  );
}

function Setup() {
  const s = store.setup.value;
  void store.keysVersion.value;
  if (!s) return null;
  const net = store.net.value;
  const guest = net?.role === 'guest';
  const mine = (slot: { peer?: string }) => !!net && slot.peer === (guest ? net.myId : undefined);
  // rows: one per slot, then players / rounds / bonus / start / back (see SetupState.setupRows)
  const R = { players: s.count, rounds: s.count + 1, bonus: s.count + 2, start: s.count + 3, back: s.count + 4 };
  const rowCls = (r: number) => `setup-row${s.row === r ? ' sel' : ''}`;
  const k = (a: KbAction) => `${actionKey(0, a)} / ${actionKey(1, a)}`;
  const dirs = (l: 0 | 1) => (['up', 'left', 'down', 'right'] as const).map((a) => actionKey(l, a)).join('');
  return (
    <div class={`panel setup${s.count > 4 ? ' many' : ''}`}>
      <h1>{s.freePlay ? 'Modo minijogos' : 'Montar a festa'}</h1>
      <div class="slots">
        {s.slots.slice(0, s.count).map((slot, i) => {
          const look = PLAYER_LOOKS[slot.color];
          return (
            <div class={`slot${s.row === i ? ' sel' : ''}`} style={{ borderColor: look.ui }} key={i}>
              <div class="slot-head" style={{ background: look.ui }}>
                J{i + 1}
                {guest && mine(slot) && ' · você'}
              </div>
              <Portrait color={slot.color} character={slot.character} size={s.count > 4 ? 56 : 72} />
              <NameField i={i} name={slot.name} />
              <button class="chip" onClick={() => act('setupToggle', i)}>
                {slot.control === 'human' ? 'Humano' : 'CPU'}
              </button>
              <div class="slot-sub">
                {slot.control === 'human' ? (
                  <span>{slot.device}</span>
                ) : (
                  <span class="arrows" onClick={() => act('setupCycle', i, 1)}>
                    ◀ {DIFF_LABEL[slot.difficulty]} ▶
                  </span>
                )}
              </div>
              <span class="arrows small" title="Trocar personagem (A)" onClick={() => act('setupCharacter', i, 1)}>
                ◀ {CHARACTERS[slot.character].label} ▶
              </span>
              {slot.control === 'human' && (
                <span class="arrows small" onClick={() => act('setupCycle', i, 1)}>
                  ◀ cor ▶
                </span>
              )}
            </div>
          );
        })}
      </div>
      <div class={rowCls(R.players)} onClick={() => act('setupCycle', R.players, 1)}>
        <span>Jogadores</span>
        <b>◀ {s.count} ▶</b>
      </div>
      {!s.freePlay && (
        <>
          <div class={rowCls(R.rounds)} onClick={() => act('setupCycle', R.rounds, 1)}>
            <span>Rodadas</span>
            <b>◀ {s.rounds} ▶</b>
          </div>
          <div class={rowCls(R.bonus)} onClick={() => act('setupCycle', R.bonus, 1)}>
            <span>Estrelas bônus</span>
            <b>{s.bonusStars ? 'Sim' : 'Não'}</b>
          </div>
        </>
      )}
      {guest ? (
        <div class="help guest-help">
          Você está na sala {net.code}. A: entrar na festa (de novo: trocar personagem) · ↑↓: personagem · ←→: cor · B: sair do card · C: digitar nome · Esc: sair da
          sala · Quem criou a sala começa a festa.
        </div>
      ) : (
        <div class="setup-buttons">
          <button class={`big-btn back${s.row === R.back ? ' sel' : ''}`} onClick={() => act('setupBack')}>
            ◀ Voltar
          </button>
          <button class={`big-btn${s.row === R.start ? ' sel' : ''}`} onClick={() => act('setupStart')}>
            {s.freePlay ? 'Escolher minijogo!' : 'Começar a festa!'}
          </button>
        </div>
      )}
      {!guest && <NetRoomPanel />}
      <div class="help">
        {s.message} · Mover: {dirs(0)} / {dirs(1)} / analógico · A: {k('a')} / A do controle · B: {k('b')} / B do controle (sair) · C (digitar nome): {k('c')} / X do controle · {actionKey(0, 'pause')}: voltar · Clique no nome para digitar · Até 6 humanos (2 teclados + 4 controles)
      </div>
    </div>
  );
}

function Portrait({ color, character = 'bunny', size = 72 }: { color: ColorId; character?: CharacterId; size?: number }) {
  const url = store.icons.value[`portrait:${character}:${color}`];
  return url ? (
    <img class="portrait" src={url} width={size} height={size} alt="" draggable={false} />
  ) : (
    <div class="portrait" style={{ width: size, height: size, background: PLAYER_LOOKS[color].ui }} />
  );
}

// ---------------------------------------------------------------------------- HUD

function HudCard({ p, corner, compact = false }: { p: HudPlayer; corner: string; compact?: boolean }) {
  const look = PLAYER_LOOKS[p.color];
  return (
    <div class={`hud-card ${corner}${p.active ? ' active' : ''}${compact ? ' compact' : ''}`} style={{ '--pc': look.ui } as never}>
      <div class="rank">{p.rank}</div>
      <div class="pwrap">
        <Portrait color={p.color} character={p.character} size={compact ? 46 : 64} />
        {p.mark && <div class={`mark ${p.mark}`} />}
      </div>
      <div class="stats">
        <div class="name">
          {p.name}
          {p.cpu && <span class="cpu">CPU</span>}
        </div>
        <div class="line">
          <Icon id="Star" size={compact ? 18 : 24} />
          <b>
            <Rolling value={p.stars} />
          </b>
          <Icon id="Coin" size={compact ? 18 : 24} />
          <b>
            <Rolling value={p.coins} />
          </b>
        </div>
        <div class="line small">
          <span class="items">
            {p.items.map((it, i) => (
              <span key={i} title={ITEM_NAMES[it]}>
                <Icon id={ITEM_ICON[it]} size={compact ? 16 : 22} />
              </span>
            ))}
          </span>
        </div>
      </div>
    </div>
  );
}

function Hud() {
  const hud = store.hud.value;
  const round = store.round.value;
  const corners = ['tl', 'tr', 'bl', 'br'];
  // 5–8 players: two side columns of compact cards
  const many = hud.length > 4;
  const half = Math.ceil(hud.length / 2);
  return (
    <>
      {many ? (
        <>
          <div class="hud-col left">
            {hud.slice(0, half).map((p) => (
              <HudCard key={p.slot} p={p} corner="" compact />
            ))}
          </div>
          <div class="hud-col right">
            {hud.slice(half).map((p) => (
              <HudCard key={p.slot} p={p} corner="" compact />
            ))}
          </div>
        </>
      ) : (
        hud.map((p, i) => <HudCard key={p.slot} p={p} corner={corners[i]!} />)
      )}
      {round && (
        <div class="round-label">
          RODADA <b>{round.round}</b> / {round.total}
        </div>
      )}
    </>
  );
}

/** Board sidebar: the last two minigames and who won them. */
function RecentGames() {
  const games = store.recentGames.value;
  const hud = store.hud.value;
  if (!games.length) return null;
  return (
    <div class={`recent-games${hud.length > 4 ? ' many' : ''}`}>
      <div class="rg-title">Últimos minigames</div>
      {games.map((g, i) => (
        <div class="rg-item" key={i}>
          <div class="rg-name">{g.title}</div>
          <div class="rg-win">
            {g.winners.length ? (
              g.winners.map((w) => {
                const p = hud.find((h) => h.slot === w);
                return p ? (
                  <span class="who" key={w} style={{ background: PLAYER_LOOKS[p.color].ui }}>
                    {p.name}
                  </span>
                ) : null;
              })
            ) : (
              <span class="none">Empate</span>
            )}
          </div>
        </div>
      ))}
    </div>
  );
}

function Banner() {
  const b = store.banner.value;
  if (!b) return null;
  return (
    <div class={`banner${b.big ? ' big' : ''}`} key={b.key} style={b.color ? { background: b.color } : {}}>
      <div class="t">{b.text}</div>
      {b.sub && <div class="s">{b.sub}</div>}
    </div>
  );
}

function Toast() {
  const t = store.toast.value;
  const [visible, setVisible] = useState(false);
  useEffect(() => {
    if (!t) return;
    setVisible(true);
    const id = setTimeout(() => setVisible(false), 1800);
    return () => clearTimeout(id);
  }, [t?.key]);
  if (!t || !visible) return null;
  return (
    <div class="toast" key={t.key}>
      {t.text}
    </div>
  );
}

function DieStrip() {
  const d = store.dieStrip.value;
  if (!d) return null;
  return (
    <div class="die-strip">
      {d.faces.map((f, i) => (
        <div key={i} class={`face${d.highlight === i ? ' on' : ''}`}>
          {f}
        </div>
      ))}
    </div>
  );
}

function TurnOrder() {
  const t = store.turnOrder.value;
  const hud = store.hud.value;
  if (!t) return null;
  return (
    <div class="panel turn-order">
      <h2>Ordem dos turnos</h2>
      <div class="to-row">
        {t.order.map((slot, i) => {
          const p = hud.find((h) => h.slot === slot);
          if (!p) return null;
          return (
            <div class="to-item" key={slot} style={{ animationDelay: `${i * 0.35}s` }}>
              <div class="place">{i + 1}</div>
              <Portrait color={p.color} character={p.character} size={64} />
              <div class="name">{p.name}</div>
              <div class="roll">{t.rolls[slot]}</div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

function Hint() {
  const h = store.hint.value;
  if (!h) return null;
  return <div class="hint">{h}</div>;
}

// ---------------------------------------------------------------------------- menus

function MenuView({ m }: { m: Menu }) {
  const pick = (i: number) => act('menuPick', m, i);
  const hud = store.hud.value;
  const who = m.slot >= 0 ? hud.find((h) => h.slot === m.slot) : undefined;
  const style = m.style ?? 'list';
  const isTitle = store.screen.value === 'title' && !store.optionsOpen.value;
  const isOptions = store.optionsOpen.value;
  return (
    <div class={`menu ${style}${m.columns ? ' grid' : ''}${isTitle ? ' title-menu' : ''}${isOptions ? ' options' : ''}${store.paused.value ? ' paused' : ''}`}>
      {(m.title || who) && (
        <div class="menu-title" style={who ? { background: PLAYER_LOOKS[who.color].ui } : {}}>
          {m.title}
        </div>
      )}
      {m.text && <div class="menu-text">{m.text}</div>}
      <div class="menu-options" style={m.columns ? { gridTemplateRows: `repeat(${Math.ceil(m.options.length / m.columns)}, auto)` } : {}}>
        {m.options.map((o, i) => (
          <button
            key={i}
            class={`opt${i === m.selected ? ' sel' : ''}${o.disabled ? ' off' : ''}`}
            onClick={() => (m.onAdjust && (m.adjustable ? m.adjustable(i) : i < m.options.length - 1) ? m.onAdjust(i, 1) : pick(i))}
            onMouseEnter={() => act('menuHover', m, i)}
          >
            {o.icon && o.icon in ITEM_ICON && <Icon id={ITEM_ICON[o.icon as ItemId]} size={26} />}
            <span class="lbl">{o.label}</span>
            {isOptions && typeof o.value === 'string' && o.value !== '' && <span class="val">◀ {o.value} ▶</span>}
            {o.keycap && <span class="keycap">{o.keycap}</span>}
          </button>
        ))}
      </div>
      {m.options[m.selected]?.hint && <div class="menu-hint">{m.options[m.selected]!.hint}</div>}
      {m.canCancel && <div class="menu-foot">B: voltar</div>}
    </div>
  );
}

function MenuLayer() {
  const m = store.menu.value;
  if (!m) return null;
  return <MenuView m={m} />;
}

// ---------------------------------------------------------------------------- minigame

/** On-screen controls list: each human's real keys (or pad buttons) next to what they do. */
function KeyHelpList({ mg, compact }: { mg: NonNullable<typeof store.minigame.value>; compact: boolean }) {
  void store.keysVersion.value;
  const hud = store.hud.value;
  if (!mg.keyHelp.length) return null;
  const rows: [keyof ReturnType<typeof deviceKeys>, string | undefined][] = [
    ['move', mg.controls.move],
    ['a', mg.controls.a],
    ['b', mg.controls.b],
    ['c', mg.controls.c],
  ];
  const LABEL = { move: 'Mover', a: 'A', b: 'B', c: 'C' } as const;
  if (compact) {
    return (
      <div class="controls-keys">
        {mg.keyHelp.map((h) => {
          const p = hud.find((x) => x.slot === h.slot);
          const keys = deviceKeys(h.device, h.both);
          return (
            <div key={h.slot}>
              <span class="who" style={{ color: PLAYER_LOOKS[p?.color ?? 'blue'].ui }}>
                {p?.name ?? `J${h.slot + 1}`}:
              </span>{' '}
              {rows
                .filter(([, what]) => what)
                .map(([k]) => (
                  <span key={k}>
                    {' '}
                    {LABEL[k]} <kbd>{keys[k]}</kbd>
                  </span>
                ))}
            </div>
          );
        })}
      </div>
    );
  }
  return (
    <div class="key-help">
      {mg.keyHelp.map((h) => {
        const p = hud.find((x) => x.slot === h.slot);
        const keys = deviceKeys(h.device, h.both);
        return (
          <div class="kh" key={h.slot} style={{ '--pc': PLAYER_LOOKS[p?.color ?? 'blue'].ui } as never}>
            <div class="kh-head">
              {p?.name ?? `J${h.slot + 1}`}
              <span>{deviceLabel(h.device)}</span>
            </div>
            {rows
              .filter(([, what]) => what)
              .map(([k, what]) => (
                <div class="kh-row" key={k}>
                  <kbd>{keys[k]}</kbd>
                  <em>{what}</em>
                </div>
              ))}
          </div>
        );
      })}
    </div>
  );
}


function MinigameLayer() {
  const mg = store.minigame.value;
  const hud = store.hud.value;
  if (!mg) return null;
  const name = (slot: number) => hud.find((h) => h.slot === slot)?.name ?? `J${slot + 1}`;
  const color = (slot: number) => PLAYER_LOOKS[hud.find((h) => h.slot === slot)?.color ?? 'blue'].ui;
  return (
    <>
      {mg.phase === 'select' && (
        <div class="panel roulette">
          <div class={`badge f-${mg.format}`}>{formatLabel(mg.format, mg.teams)}</div>
          <h2>Minigame!</h2>
          <div class="wheel">
            {mg.rouletteNames.map((n, i) => (
              <div key={n} class={`wheel-item${i === mg.rouletteIndex ? ' on' : ''}`}>
                {n}
              </div>
            ))}
          </div>
        </div>
      )}
      {mg.phase === 'intro' && (
        <div class="panel mg-intro">
          <div class={`badge f-${mg.format}`}>{formatLabel(mg.format, mg.teams)}</div>
          <h1>{mg.title}</h1>
          <p class="goal">{mg.instructions}</p>
          {mg.format !== 'ffa' && (
            <div class="teams">
              {mg.teams.map((t, k) => (
                <div class="team" key={k}>
                  {t.map((s) => (
                    <span class="pill" style={{ background: color(s) }} key={s}>
                      {name(s)}
                    </span>
                  ))}
                </div>
              ))}
            </div>
          )}
          <div class="controls">
            {mg.controls.move && (
              <div>
                <b>Mover</b> {mg.controls.move}
              </div>
            )}
            {mg.controls.a && (
              <div>
                <b>A</b> {mg.controls.a}
              </div>
            )}
            {mg.controls.b && (
              <div>
                <b>B</b> {mg.controls.b}
              </div>
            )}
            {mg.controls.c && (
              <div>
                <b>C</b> {mg.controls.c}
              </div>
            )}
          </div>
          <KeyHelpList mg={mg} compact />
          {mg.loading < 1 && <div class="label">Carregando… {Math.round(mg.loading * 100)}%</div>}
          <div class="ready-row">
            {mg.ready.map((r, slot) => (
              <div key={slot} class={`ready${r ? ' on' : ''}`} style={{ borderColor: color(slot) }}>
                {name(slot)}: {r ? 'Pronto!' : 'A: pronto · B: treinar'}
              </div>
            ))}
          </div>
        </div>
      )}
      {(mg.phase === 'play' || mg.phase === 'countdown' || mg.phase === 'finish') && (
        <>
          <div class="mg-top">
            <span class="mg-title">{mg.title}</span>
            {mg.timer >= 0 && <span class="timer">{mg.timer}</span>}
          </div>
          <KeyHelpList mg={mg} compact={false} />
          {mg.scores.length > 0 && (
            <div class="mg-scores">
              {mg.scores.map((s, slot) =>
                s === '' ? null : (
                  <div key={slot} class="mg-score" style={{ background: color(slot) }}>
                    {name(slot)} <b>{s}</b>
                  </div>
                ),
              )}
            </div>
          )}
        </>
      )}
      {mg.countdown && (
        <div class="countdown" key={mg.countdown}>
          {mg.countdown}
        </div>
      )}
      {mg.phase === 'result' && mg.result && (
        <div class="panel mg-result">
          <h1>{mg.title}</h1>
          <div class="places">
            {mg.result.placements.map((group, rank) => (
              <div class="place-row" key={rank}>
                <span class="place">{mg.format === 'ffa' || mg.format === 'duel' ? `${rank + 1}.` : rank === 0 ? 'Vencedores' : 'Perdedores'}</span>
                {group.map((s) => (
                  <span class="pill" style={{ background: color(s) }} key={s}>
                    {name(s)}
                    {!store.freePlay.value && (
                      <b class={mg.result!.deltas[s]! >= 0 ? 'plus' : 'minus'}>
                        {mg.result!.deltas[s]! >= 0 ? '+' : '−'}
                        {Math.abs(mg.result!.deltas[s]!)}
                      </b>
                    )}
                  </span>
                ))}
              </div>
            ))}
          </div>
          <div class="help">A: continuar</div>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------- results

function ResultsLayer() {
  const r = store.results.value;
  const hud = store.hud.value;
  if (!r) return null;
  const p = (slot: number) => hud.find((h) => h.slot === slot);
  return (
    <>
      {r.phase === 'bonus' && (
        <div class="panel bonus">
          <h1>Estrelas bônus</h1>
          {r.bonus.length === 0 && <p>As estrelas bônus estão desligadas.</p>}
          {r.bonus.map((b, i) => (
            <div class={`bonus-row${b.revealed ? ' on' : ''}`} key={i}>
              <Icon id="Star" size={34} />
              <div>
                <div class="bt">{b.title}</div>
                <div class="bw">{b.revealed ? (b.slots.length ? b.slots.map((s) => p(s)?.name).join(', ') : 'Ninguém') : '?'}</div>
              </div>
            </div>
          ))}
        </div>
      )}
      {r.phase === 'podium' && (
        <div class="panel podium">
          <h1>{p(r.ranking[0]!)?.name} venceu!</h1>
          <table>
            <thead>
              <tr>
                <th />
                <th>Jogador</th>
                <th>★</th>
                <th>Moedas</th>
                <th>Moedas de minigame</th>
                <th>Máx. de moedas</th>
                <th>Casas de evento</th>
                <th>Casas andadas</th>
              </tr>
            </thead>
            <tbody>
              {r.ranking.map((slot, i) => {
                const st = r.stats.find((s) => s.slot === slot)!;
                const pl = p(slot);
                return (
                  <tr key={slot}>
                    <td class="place">{i + 1}</td>
                    <td>
                      <span class="pill" style={{ background: PLAYER_LOOKS[pl?.color ?? 'blue'].ui }}>
                        {pl?.name}
                      </span>
                    </td>
                    <td>{st.stars}</td>
                    <td>{st.coins}</td>
                    <td>{st.minigameCoins}</td>
                    <td>{st.maxCoins}</td>
                    <td>{st.eventLandings}</td>
                    <td>{st.spacesMoved}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------- root

export function App() {
  const screen = store.screen.value;
  return (
    <div class={`ui-root screen-${screen}${store.mapMode.value ? ' map' : ''}`}>
      {screen === 'boot' && <Loading />}
      {screen === 'title' && <Title />}
      {screen === 'setup' && <Setup />}
      {!store.freePlay.value && (screen === 'board' || screen === 'results' || (screen === 'minigame' && store.minigame.value?.phase === 'result')) && <Hud />}
      {screen === 'board' && (
        <>
          <TurnOrder />
          <DieStrip />
          <RecentGames />
        </>
      )}
      {screen === 'minigame' && <MinigameLayer />}
      {screen === 'results' && <ResultsLayer />}
      <Banner />
      <Toast />
      <Hint />
      {store.paused.value && <div class="pause-dim" />}
      <MenuLayer />
      {screen !== 'setup' && screen !== 'title' && <NetBadge />}
      <NetJoinDialog />
      <NetLeaveDialog />
      <NetStatus />
    </div>
  );
}

// ---------------------------------------------------------------------------- online

/** Host's setup screen: room code, link and who is connected. */
function NetRoomPanel() {
  const net = store.net.value;
  const [copied, setCopied] = useState(false);
  if (!net) return null;
  const copy = () => {
    void navigator.clipboard?.writeText(net.link).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    });
  };
  return (
    <div class="net-room">
      <div class="net-code">
        Sala <b>{net.code}</b>
      </div>
      <button class="chip" onClick={copy}>
        {copied ? 'Link copiado!' : 'Copiar link para os amigos'}
      </button>
      <div class="net-peers">
        {net.peers.length ? net.peers.map((p) => <span key={p.id}>Online {p.n} · {p.ping} ms</span>) : <span>Ninguém conectado ainda</span>}
      </div>
    </div>
  );
}

/** Small room badge during the match. */
function NetBadge() {
  const net = store.net.value;
  if (!net || net.status !== 'open') return null;
  const ping = net.role === 'guest' ? null : net.peers.map((p) => `${p.n}: ${p.ping} ms`).join(' · ');
  return (
    <div class="net-badge">
      Online · sala {net.code}
      {net.role === 'guest' ? ` · você é o online ${net.myN}` : ping ? ` · ${ping}` : ''}
    </div>
  );
}

function NetJoinDialog() {
  const d = store.netJoin.value;
  const ref = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (d) ref.current?.focus();
  }, [!!d]);
  if (!d) return null;
  const submit = () => act('netJoin', ref.current?.value ?? d.code);
  return (
    <div class="net-dialog">
      <div class="menu-title">Entrar numa sala</div>
      <div class="menu-text">Digite o código de 5 letras que o anfitrião passou.</div>
      <input
        ref={ref}
        class="net-input"
        value={d.code}
        maxLength={8}
        spellcheck={false}
        autocomplete="off"
        onInput={(e) => (store.netJoin.value = { code: (e.currentTarget as HTMLInputElement).value.toUpperCase(), error: '' })}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            submit();
          } else if (e.key === 'Escape') {
            e.preventDefault();
            act('netJoinCancel');
          }
        }}
      />
      {d.error && <div class="net-error">{d.error}</div>}
      <div class="net-buttons">
        <button class="opt" onClick={() => act('netJoinCancel')}>
          Voltar
        </button>
        <button class="opt sel" onClick={submit}>
          Entrar
        </button>
      </div>
    </div>
  );
}

function NetLeaveDialog() {
  if (!store.netLeave.value) return null;
  const host = store.net.value?.role === 'host';
  return (
    <div class="net-dialog">
      <div class="menu-title">Sair da sala?</div>
      <div class="menu-text">{host ? 'A sala fecha para todos.' : 'Seus jogadores viram CPU.'} A: sair · B: continuar jogando</div>
      <div class="net-buttons">
        <button class="opt" onClick={() => act('netStay')}>
          Continuar
        </button>
        <button class="opt sel" onClick={() => act('netLeave')}>
          Sair da sala
        </button>
      </div>
    </div>
  );
}

function NetStatus() {
  const t = store.netStatus.value;
  if (!t) return null;
  return <div class="net-status">{t}</div>;
}
