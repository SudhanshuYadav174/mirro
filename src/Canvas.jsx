import React, {
  useEffect,
  useMemo,
  useRef,
  useState,
  useImperativeHandle,
  forwardRef,
  useCallback,
} from 'react';
import {
  MousePointer2,
  Hand,
  StickyNote,
  Square,
  Circle,
  Type,
  ArrowUpRight,
  Frame,
  Undo2,
  Redo2,
  Minus,
  Plus,
  Maximize,
  Trash2,
  Copy,
  Mic,
  MessageCircle,
  Layers,
  ChevronDown,
  Keyboard,
  Pencil,
} from 'lucide-react';
import { makeId, put, unpack } from './sync';
import { bounds, endpoints } from './export';
const COLORS = [
  '#fff0a6',
  '#ffcad6',
  '#c5e9d7',
  '#cbdcff',
  '#e4d7fc',
  '#ffffff',
  '#d7f0f7',
  '#f9dbb7',
];
const TOOLS = [
  ['select', MousePointer2, 'Select (V)'],
  ['hand', Hand, 'Pan (H)'],
  ['sticky', StickyNote, 'Sticky note (N)'],
  ['rect', Square, 'Rectangle (R)'],
  ['ellipse', Circle, 'Ellipse (O)'],
  ['text', Type, 'Text (T)'],
  ['connector', ArrowUpRight, 'Connector (C)'],
  ['frame', Frame, 'Frame (F)'],
];
const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const isInput = (e) =>
  ['INPUT', 'TEXTAREA', 'SELECT'].includes(e.target?.tagName) || e.target?.isContentEditable;
const toolKeys = {
  v: 'select',
  h: 'hand',
  n: 'sticky',
  r: 'rect',
  o: 'ellipse',
  t: 'text',
  c: 'connector',
  f: 'frame',
};
const defaults = {
  sticky: { w: 175, h: 145, text: 'New idea' },
  rect: { w: 190, h: 100, text: 'Rectangle' },
  ellipse: { w: 170, h: 110, text: 'Ellipse' },
  text: { w: 230, h: 75, text: 'Type your text', color: '#ffffff' },
  frame: { w: 440, h: 300, text: 'Untitled frame', color: '#ffffff' },
};
function IconButton({ icon: Icon, label, active, disabled, onClick, children, className = '' }) {
  return (
    <button
      type="button"
      className={'icon-button ' + (active ? 'active ' : '') + className}
      title={label}
      aria-label={label}
      disabled={disabled}
      onClick={onClick}
    >
      {Icon && <Icon size={19} strokeWidth={1.9} />}
      {children}
    </button>
  );
}

const ObjectShape = React.memo(function ObjectShape({
  o,
  selected,
  onDown,
  onDouble,
  byId,
  commentCount,
  remote,
  zoom,
  simplified,
}) {
  const stroke = selected
    ? '#6351dd'
    : remote
      ? '#27ad88'
      : o.type === 'frame'
        ? '#b9bdce'
        : '#8f93ab';
  if (o.type === 'connector') {
    const [a, b] = endpoints(o, byId);
    return (
      <g
        data-object-id={o.id}
        onPointerDown={(e) => onDown(e, o)}
        onDoubleClick={(e) => onDouble(e, o)}
        className="canvas-object"
      >
        <path
          d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`}
          stroke="transparent"
          strokeWidth={Math.max(14, 12 / zoom)}
          fill="none"
        />
        <path
          d={`M ${a.x} ${a.y} L ${b.x} ${b.y}`}
          stroke={selected ? '#6351dd' : '#777c92'}
          strokeWidth={selected ? 3 : 2.4}
          fill="none"
          markerEnd={selected ? 'url(#arrow-active)' : 'url(#arrow)'}
        />
      </g>
    );
  }
  const fill = o.type === 'frame' ? '#ffffff' : o.color || '#fff0a6';
  const shape =
    o.type === 'ellipse' ? (
      <ellipse
        cx={o.w / 2}
        cy={o.h / 2}
        rx={o.w / 2}
        ry={o.h / 2}
        fill={fill}
        stroke={stroke}
        strokeWidth={selected ? 2.3 : 1.2}
      />
    ) : o.type === 'text' ? (
      <rect
        width={o.w}
        height={o.h}
        rx="4"
        fill="transparent"
        stroke={selected ? stroke : 'transparent'}
        strokeWidth="1.8"
      />
    ) : (
      <rect
        width={o.w}
        height={o.h}
        rx={o.type === 'frame' ? 12 : 7}
        fill={fill}
        fillOpacity={o.type === 'frame' ? 0.76 : 1}
        stroke={o.type === 'sticky' && !selected && !remote ? '#0000000b' : stroke}
        strokeWidth={selected ? 2.3 : o.type === 'frame' ? 1.5 : 1.1}
        strokeDasharray={o.type === 'frame' ? '7 5' : undefined}
        className={o.type === 'sticky' && zoom > 0.35 ? 'sticky-shadow' : ''}
      />
    );
  return (
    <g
      transform={`translate(${o.x} ${o.y})`}
      data-object-id={o.id}
      onPointerDown={(e) => onDown(e, o)}
      onDoubleClick={(e) => onDouble(e, o)}
      className="canvas-object"
      role="button"
      aria-label={o.type + ': ' + (o.text || 'untitled').slice(0, 80)}
    >
      {shape}
      {o.type === 'frame' && (
        <rect
          x="0"
          y="0"
          width={o.w}
          height="48"
          rx="10"
          fill={o.color && o.color !== '#ffffff' ? o.color : '#f0f1f8'}
          opacity=".9"
        />
      )}
      {(!simplified || (o.type === 'frame' ? 18 : o.fontSize || 16) * zoom >= 8) && (
        <foreignObject
          x={o.type === 'ellipse' ? 18 : 13}
          y={o.type === 'frame' ? 9 : 10}
          width={Math.max(1, o.w - (o.type === 'ellipse' ? 36 : 26))}
          height={o.type === 'frame' ? 32 : Math.max(1, o.h - 20)}
          pointerEvents="none"
        >
          <div
            className={'object-text ' + o.type}
            style={{ fontSize: o.type === 'frame' ? 18 : o.fontSize || 16, color: '#292940' }}
          >
            {o.text}
          </div>
        </foreignObject>
      )}
      {commentCount > 0 && (
        <g transform={`translate(${o.w - 17},-11)`}>
          <circle r="13" fill="#7963eb" stroke="#fff" strokeWidth="2" />
          <text x="0" y="4" fill="white" fontSize="11" textAnchor="middle">
            {commentCount}
          </text>
        </g>
      )}
    </g>
  );
});
export default forwardRef(function Canvas(
  {
    sync,
    comments,
    selection,
    setSelection,
    canEdit,
    onComment,
    onToast,
    boardName,
    voice,
    onVoice,
  },
  ref,
) {
  const { objects, presence, self, live, undoState } = sync;
  const canvas = useRef(null),
    size = useRef({ w: 1000, h: 700 }),
    [viewport, setViewport] = useState({ x: 65, y: 50, k: 1 }),
    vp = useRef(viewport);
  vp.current = viewport;
  const [tool, setTool] = useState('select'),
    [color, setColor] = useState(COLORS[0]),
    [preview, setPreview] = useState({}),
    [connector, setConnector] = useState(null),
    [lasso, setLasso] = useState(null),
    [editing, setEditing] = useState(null),
    [space, setSpace] = useState(false),
    [help, setHelp] = useState(false);
  const gesture = useRef(null),
    pointers = useRef(new Map()),
    fitted = useRef(false),
    lastPointer = useRef({ x: 0, y: 0 });
  const displayed = useMemo(
    () => objects.map((o) => (preview[o.id] ? { ...o, ...preview[o.id] } : o)),
    [objects, preview],
  );
  const byId = useMemo(() => new Map(displayed.map((o) => [o.id, o])), [displayed]);
  const selected = useMemo(() => new Set(selection), [selection]);
  const remoteSelected = useMemo(
    () => new Set(presence.filter((p) => p.client_id !== self).flatMap((p) => p.selected || [])),
    [presence, self],
  );
  const commentCounts = useMemo(() => {
    const m = new Map();
    for (const c of comments)
      if (!c.parent_id && !c.resolved) m.set(c.object_id, (m.get(c.object_id) || 0) + 1);
    return m;
  }, [comments]);
  const rect = () => canvas.current?.getBoundingClientRect();
  const localPoint = (e) => {
    const r = rect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const world = (p) => ({
    x: (p.x - vp.current.x) / vp.current.k,
    y: (p.y - vp.current.y) / vp.current.k,
  });
  function fit(items = objects) {
    const b = bounds(items);
    const r = rect();
    if (!r) return;
    const k = clamp(
      Math.min((r.width - (r.width < 600 ? 36 : 110)) / b.w, (r.height - 100) / b.h),
      0.08,
      1.45,
    );
    setViewport({ x: r.width / 2 - (b.x + b.w / 2) * k, y: r.height / 2 - (b.y + b.h / 2) * k, k });
  }
  useEffect(() => {
    const ro = new ResizeObserver(([e]) => {
      size.current = { w: e.contentRect.width, h: e.contentRect.height };
    });
    if (canvas.current) ro.observe(canvas.current);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    if (!fitted.current && ['synced', 'offline'].includes(sync.status) && live.current?.map) {
      fitted.current = true;
      const initial = unpack(live.current.map);
      if (initial.length) requestAnimationFrame(() => fit(initial));
    }
  }, [sync.status, objects.length]);
  function changeZoom(factor, p = { x: size.current.w / 2, y: size.current.h / 2 }) {
    setViewport((v) => {
      const k = clamp(v.k * factor, 0.055, 4);
      return { x: p.x - ((p.x - v.x) * k) / v.k, y: p.y - ((p.y - v.y) * k) / v.k, k };
    });
  }
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const wheel = (e) => {
      if (e.target.closest?.('.canvas-controls,.object-editor,.tool-rail,.selection-bar')) return;
      e.preventDefault();
      if (e.ctrlKey || e.metaKey || !e.shiftKey)
        changeZoom(Math.exp(-e.deltaY * 0.0015), localPoint(e));
      else setViewport((v) => ({ ...v, x: v.x - e.deltaY, y: v.y - e.deltaX }));
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);
  function transaction(fn) {
    if (!canEdit) return;
    live.current?.stopCapture();
    live.current?.edit(fn);
    live.current?.stopCapture();
  }
  function add(type, point, text) {
    if (!canEdit) return;
    const proto = defaults[type] || defaults.sticky;
    const oid = makeId();
    const obj = {
      ...proto,
      type,
      x: point.x,
      y: point.y,
      color: proto.color || color,
      fontSize: 16,
      text: text ?? proto.text,
    };
    transaction((m) => put(m, oid, obj));
    setSelection([oid]);
    setTool('select');
    if (text === undefined && type !== 'frame')
      setTimeout(() => setEditing({ id: oid, value: obj.text, replace: true }), 50);
    return oid;
  }
  function update(ids, patch) {
    transaction((m) =>
      ids.forEach((oid) => {
        if (m.has(oid)) put(m, oid, patch);
      }),
    );
  }
  function remove() {
    if (!canEdit || !selection.length) return;
    transaction((m) => {
      for (const id of selection) m.delete(id);
      for (const o of objects)
        if (o.type === 'connector' && (selected.has(o.from) || selected.has(o.to))) m.delete(o.id);
    });
    setSelection([]);
  }
  function duplicate() {
    if (!canEdit) return;
    const clones = selection.map((id) => byId.get(id)).filter(Boolean);
    const newIds = clones.map(() => makeId());
    transaction((m) =>
      clones.forEach((o, i) =>
        put(m, newIds[i], {
          ...o,
          x: o.x + 30,
          y: o.y + 30,
          ...(o.type === 'connector' ? { x2: (o.x2 || 0) + 30, y2: (o.y2 || 0) + 30 } : {}),
        }),
      ),
    );
    setSelection(newIds);
  }
  function finishEdit() {
    if (!editing) return;
    const old = byId.get(editing.id);
    if (old && old.text !== editing.value) update([editing.id], { text: editing.value });
    setEditing(null);
  }
  useImperativeHandle(
    ref,
    () => ({
      fit,
      focus: (ids) => {
        const target = objects.filter((o) => ids.includes(o.id));
        if (target.length) {
          setSelection(ids);
          fit(target);
        }
      },
      addSticky: (text) =>
        add('sticky', world({ x: size.current.w / 2 - 80, y: size.current.h / 2 - 70 }), text),
      selectAll: () => setSelection(objects.filter((o) => o.type === 'sticky').map((o) => o.id)),
    }),
    [objects, canEdit, viewport, color],
  );
  useEffect(() => {
    const keydown = (e) => {
      if (isInput(e)) return;
      if (e.code === 'Space') {
        e.preventDefault();
        setSpace(true);
      }
      if (e.key === 'Escape') {
        setEditing(null);
        setConnector(null);
        setSelection([]);
        setTool('select');
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (canEdit) {
          e.shiftKey ? live.current?.undo.redo() : live.current?.undo.undo();
        }
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        if (canEdit) live.current?.undo.redo();
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        setSelection(objects.map((o) => o.id));
        return;
      }
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'd') {
        e.preventDefault();
        duplicate();
        return;
      }
      if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        remove();
      }
      if (!e.ctrlKey && !e.metaKey && toolKeys[e.key.toLowerCase()]) {
        setTool(toolKeys[e.key.toLowerCase()]);
        setConnector(null);
      }
      if (e.key === '+' || e.key === '=') changeZoom(1.15);
      if (e.key === '-') changeZoom(0.87);
      if (e.key === '0') fit();
    };
    const keyup = (e) => {
      if (e.code === 'Space') setSpace(false);
    };
    window.addEventListener('keydown', keydown);
    window.addEventListener('keyup', keyup);
    return () => {
      window.removeEventListener('keydown', keydown);
      window.removeEventListener('keyup', keyup);
    };
  }, [selection, objects, canEdit, editing, viewport]);
  function pickTool(next) {
    if (!canEdit && !['select', 'hand'].includes(next)) return;
    setTool(next);
    setConnector(null);
    if (next !== 'select') setSelection([]);
  }
  function down(e, o = null, resize = false) {
    if (e.button === 2) return;
    if (e.target.closest?.('textarea,input,button')) return;
    e.stopPropagation();
    if (editing) finishEdit();
    const p = localPoint(e),
      w = world(p);
    pointers.current.set(e.pointerId, p);
    try {
      canvas.current.setPointerCapture(e.pointerId);
    } catch {}
    if (pointers.current.size === 2) {
      const [a, b] = [...pointers.current.values()];
      gesture.current = {
        kind: 'pinch',
        distance: Math.hypot(a.x - b.x, a.y - b.y),
        center: { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 },
        v: { ...vp.current },
      };
      return;
    }
    if (space || tool === 'hand' || e.button === 1 || (!canEdit && (!o || tool !== 'select'))) {
      gesture.current = { kind: 'pan', p, v: { ...vp.current } };
      return;
    }
    if (tool === 'connector' && canEdit) {
      if (!connector) {
        setConnector({ point: w, from: o?.id || '' });
        return;
      }
      if (connector.from && connector.from === o?.id) {
        setConnector(null);
        return;
      }
      const oid = makeId();
      transaction((m) =>
        put(m, oid, {
          type: 'connector',
          x: connector.point.x,
          y: connector.point.y,
          x2: w.x,
          y2: w.y,
          w: Math.max(12, Math.abs(w.x - connector.point.x)),
          h: Math.max(12, Math.abs(w.y - connector.point.y)),
          from: connector.from,
          to: o?.id || '',
          color: '#777c92',
          text: '',
        }),
      );
      setConnector(null);
      setSelection([oid]);
      setTool('select');
      return;
    }
    if (tool !== 'select' && canEdit) {
      add(tool, w);
      return;
    }
    if (resize && o && canEdit) {
      gesture.current = { kind: 'resize', start: w, object: o, corner: resize, last: null };
      return;
    }
    if (o) {
      const next = e.shiftKey
        ? selected.has(o.id)
          ? selection.filter((x) => x !== o.id)
          : [...selection, o.id]
        : selected.has(o.id)
          ? selection
          : [o.id];
      setSelection(next);
      if (canEdit && next.includes(o.id)) {
        const originals = next.map((id) => byId.get(id)).filter(Boolean);
        gesture.current = { kind: 'move', start: w, originals, last: null };
      }
      return;
    }
    if (e.shiftKey) {
      gesture.current = { kind: 'lasso', start: w };
      setLasso({ x: w.x, y: w.y, w: 0, h: 0 });
      return;
    }
    setSelection([]);
    gesture.current = { kind: 'pan', p, v: { ...vp.current } };
  }
  function move(e) {
    const p = localPoint(e),
      w = world(p);
    lastPointer.current = w;
    if (pointers.current.has(e.pointerId)) pointers.current.set(e.pointerId, p);
    live.current?.cursor(w.x, w.y, selection);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch') {
      if (pointers.current.size < 2) return;
      const [a, b] = [...pointers.current.values()];
      const center = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const k = clamp(
        (g.v.k * Math.hypot(a.x - b.x, a.y - b.y)) / Math.max(1, g.distance),
        0.055,
        4,
      );
      setViewport({
        x: center.x - ((g.center.x - g.v.x) * k) / g.v.k,
        y: center.y - ((g.center.y - g.v.y) * k) / g.v.k,
        k,
      });
      return;
    }
    if (g.kind === 'pan') {
      setViewport({ ...g.v, x: g.v.x + p.x - g.p.x, y: g.v.y + p.y - g.p.y });
      return;
    }
    if (g.kind === 'move') {
      const dx = w.x - g.start.x,
        dy = w.y - g.start.y;
      if (Math.abs(dx) + Math.abs(dy) < 2) return;
      g.last = Object.fromEntries(
        g.originals.map((o) => [
          o.id,
          {
            x: o.x + dx,
            y: o.y + dy,
            ...(o.type === 'connector' && !o.from && !o.to
              ? { x2: (o.x2 || 0) + dx, y2: (o.y2 || 0) + dy }
              : {}),
          },
        ]),
      );
      setPreview(g.last);
    }
    if (g.kind === 'resize') {
      const o = g.object;
      const dx = w.x - g.start.x,
        dy = w.y - g.start.y,
        west = g.corner.includes('w'),
        north = g.corner.includes('n');
      const width = clamp(o.w + (west ? -dx : dx), 30, 15000),
        height = clamp(o.h + (north ? -dy : dy), 30, 15000);
      g.last = {
        [o.id]: {
          w: width,
          h: height,
          x: west ? o.x + o.w - width : o.x,
          y: north ? o.y + o.h - height : o.y,
        },
      };
      setPreview(g.last);
    }
    if (g.kind === 'lasso')
      setLasso({
        x: Math.min(w.x, g.start.x),
        y: Math.min(w.y, g.start.y),
        w: Math.abs(w.x - g.start.x),
        h: Math.abs(w.y - g.start.y),
      });
  }
  function up(e) {
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (!g) return;
    if (g.kind === 'pinch' && pointers.current.size) return;
    gesture.current = null;
    if (g.last) {
      transaction((m) =>
        Object.entries(g.last).forEach(([id, p]) => {
          if (m.has(id)) put(m, id, p);
        }),
      );
      setPreview({});
    }
    if (g.kind === 'lasso' && lasso) {
      setSelection(
        objects
          .filter(
            (o) =>
              o.type !== 'frame' &&
              o.x < lasso.x + lasso.w &&
              o.x + o.w > lasso.x &&
              o.y < lasso.y + lasso.h &&
              o.y + o.h > lasso.y,
          )
          .map((o) => o.id),
      );
      setLasso(null);
    }
  }
  const double = (e, o) => {
    e.stopPropagation();
    if (canEdit && o.type !== 'connector') {
      setSelection([o.id]);
      setEditing({ id: o.id, value: o.text || '', replace: false });
    }
  };
  // Stable pointer callbacks keep unchanged SVG objects memoized during pan/presence updates.
  const handlers = useRef({ down, double });
  handlers.current = { down, double };
  const objectDown = useCallback((e, o) => handlers.current.down(e, o), []);
  const objectDouble = useCallback((e, o) => handlers.current.double(e, o), []);
  const visible = useMemo(() => {
    const x = -viewport.x / viewport.k - 180,
      y = -viewport.y / viewport.k - 180,
      w = size.current.w / viewport.k + 360,
      h = size.current.h / viewport.k + 360;
    return displayed
      .filter(
        (o) =>
          o.type === 'connector' ||
          (o.x + o.w >= x && o.x <= x + w && o.y + o.h >= y && o.y <= y + h),
      )
      .sort(
        (a, b) =>
          (a.type === 'frame' ? -2 : a.type === 'connector' ? -1 : 0) -
            (b.type === 'frame' ? -2 : b.type === 'connector' ? -1 : 0) || a.z - b.z,
      );
  }, [displayed, viewport]);
  const active = selection.length === 1 ? byId.get(selection[0]) : null;
  const editObject = editing && byId.get(editing.id);
  const k = viewport.k;
  const allBounds = useMemo(() => bounds(objects), [objects]);
  const miniPaths = useMemo(() => {
    const groups = new Map();
    for (const o of objects) {
      if (o.type === 'connector') continue;
      const color = o.type === 'frame' ? '#dbe0ef' : o.color || '#d2d1ec';
      groups.set(color, (groups.get(color) || '') + `M${o.x},${o.y}h${o.w}v${o.h}h-${o.w}z `);
    }
    return [...groups];
  }, [objects]);
  return (
    <div
      className={'canvas-surface ' + (space || tool === 'hand' ? 'pan-mode' : '')}
      ref={canvas}
      onPointerDown={(e) => down(e)}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      onContextMenu={(e) => e.preventDefault()}
      style={{
        backgroundSize: `${Math.max(14, 22 * k)}px ${Math.max(14, 22 * k)}px`,
        backgroundPosition: `${viewport.x}px ${viewport.y}px`,
      }}
    >
      <svg
        className="world"
        width="100%"
        height="100%"
        aria-label="Collaborative whiteboard canvas"
      >
        <defs>
          <marker
            id="arrow"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10Z" fill="#777c92" />
          </marker>
          <marker
            id="arrow-active"
            viewBox="0 0 10 10"
            refX="9"
            refY="5"
            markerWidth="7"
            markerHeight="7"
            orient="auto-start-reverse"
          >
            <path d="M0 0 L10 5 L0 10Z" fill="#6351dd" />
          </marker>
        </defs>
        <g transform={`translate(${viewport.x} ${viewport.y}) scale(${k})`}>
          {visible.map((o) => (
            <ObjectShape
              key={o.id}
              o={o}
              selected={selected.has(o.id)}
              onDown={objectDown}
              onDouble={objectDouble}
              byId={o.type === 'connector' ? byId : undefined}
              commentCount={commentCounts.get(o.id)}
              remote={remoteSelected.has(o.id)}
              zoom={k}
              simplified={objects.length > 250}
            />
          ))}
          {active && active.type !== 'connector' && canEdit && !editing && (
            <g transform={`translate(${active.x} ${active.y})`}>
              <rect
                width={active.w}
                height={active.h}
                fill="none"
                stroke="#6351dd"
                strokeWidth={1.5 / k}
                pointerEvents="none"
              />
              {[
                [0, 0, 'nw'],
                [active.w, 0, 'ne'],
                [0, active.h, 'sw'],
                [active.w, active.h, 'se'],
              ].map(([x, y, corner]) => (
                <rect
                  key={corner}
                  x={x - 6 / k}
                  y={y - 6 / k}
                  width={12 / k}
                  height={12 / k}
                  rx={2 / k}
                  stroke="#6351dd"
                  strokeWidth={1.5 / k}
                  fill="white"
                  style={{
                    cursor: corner === 'nw' || corner === 'se' ? 'nwse-resize' : 'nesw-resize',
                  }}
                  onPointerDown={(e) => down(e, active, corner)}
                  aria-label={'Resize selection ' + corner}
                />
              ))}
            </g>
          )}
          {connector && (
            <g pointerEvents="none">
              <circle cx={connector.point.x} cy={connector.point.y} r={6 / k} fill="#6351dd" />
              <text
                x={connector.point.x + 10 / k}
                y={connector.point.y - 10 / k}
                fontSize={12 / k}
                fill="#6351dd"
              >
                Choose destination
              </text>
            </g>
          )}
          {lasso && (
            <rect
              {...lasso}
              fill="#6351dd15"
              stroke="#6351dd"
              strokeWidth={1 / k}
              strokeDasharray="5 4"
              pointerEvents="none"
            />
          )}
          {presence
            .filter((p) => p.client_id !== self && Number.isFinite(p.x) && Number.isFinite(p.y))
            .map((p) => (
              <g
                key={p.client_id}
                transform={`translate(${p.x} ${p.y}) scale(${1 / k})`}
                pointerEvents="none"
              >
                <path
                  d="M0 0 L2 18 L7 12 L14 14 Z"
                  fill={p.color}
                  stroke="white"
                  strokeWidth="1.1"
                />
                <rect
                  x="12"
                  y="15"
                  width={Math.max(65, p.name.length * 7 + 14)}
                  height="25"
                  rx="5"
                  fill={p.color}
                />
                <text x="19" y="32" fill="#fff" fontSize="12" fontWeight="600">
                  {p.name}
                </text>
              </g>
            ))}
        </g>
      </svg>
      {!objects.length && (
        <div className="canvas-empty" onPointerDown={(e) => e.stopPropagation()}>
          <div className="empty-sticky">
            <StickyNote size={35} />
          </div>
          <h2>{canEdit ? 'Your canvas is ready' : 'Nothing on this board yet'}</h2>
          <p>
            {canEdit
              ? 'Start with a sticky note, add a shape, or ask Mirro AI to build a diagram.'
              : 'New edits will appear here in real time.'}
          </p>
          {canEdit && (
            <button
              className="primary"
              onClick={() =>
                add('sticky', world({ x: size.current.w / 2 - 90, y: size.current.h / 2 - 70 }))
              }
            >
              <Plus size={17} /> Add sticky note
            </button>
          )}
        </div>
      )}
      <div
        className="tool-rail"
        onPointerDown={(e) => e.stopPropagation()}
        role="toolbar"
        aria-label="Canvas tools"
      >
        {TOOLS.map(([name, Icon, label]) => (
          <IconButton
            key={name}
            icon={Icon}
            label={label}
            active={tool === name}
            disabled={!canEdit && !['select', 'hand'].includes(name)}
            onClick={() => pickTool(name)}
          />
        ))}
        <div className="rail-divider" />
        <IconButton
          icon={Mic}
          label="Voice to sticky note"
          disabled={!canEdit}
          active={voice}
          onClick={onVoice}
        />
      </div>
      {selection.length > 0 && (
        <div className="selection-bar" onPointerDown={(e) => e.stopPropagation()}>
          <span className="selected-label">{selection.length} selected</span>
          {canEdit && (
            <>
              <div className="swatches">
                {COLORS.slice(0, 6).map((c) => (
                  <button
                    key={c}
                    className={(active?.color === c ? 'chosen ' : '') + 'swatch'}
                    aria-label={'Color ' + c}
                    title={'Color ' + c}
                    style={{ background: c }}
                    onClick={() => {
                      setColor(c);
                      update(selection, { color: c });
                    }}
                  />
                ))}
              </div>
              <div className="mini-divider" />
              <IconButton
                icon={Pencil}
                label="Edit text"
                disabled={!active || active.type === 'connector'}
                onClick={() =>
                  setEditing({ id: active.id, value: active.text || '', replace: false })
                }
              />
              <IconButton icon={Copy} label="Duplicate selection" onClick={duplicate} />
              <IconButton icon={Trash2} label="Delete selection" onClick={remove} />
            </>
          )}
          <IconButton
            icon={MessageCircle}
            label="Comment on object"
            disabled={selection.length !== 1}
            onClick={() => onComment(selection[0])}
          />
        </div>
      )}
      {editObject && (
        <textarea
          className="object-editor"
          style={{
            left: viewport.x + editObject.x * k + 8 * k,
            top: viewport.y + editObject.y * k + 8 * k,
            width: Math.max(80, (editObject.w - 16) * k),
            height: Math.max(45, (editObject.h - 16) * k),
            fontSize: Math.max(12, (editObject.fontSize || 16) * k),
          }}
          autoFocus
          ref={(el) => {
            if (el && editing.replace) {
              el.select();
              setEditing((x) => ({ ...x, replace: false }));
            }
          }}
          value={editing.value}
          onChange={(e) => setEditing((x) => ({ ...x, value: e.target.value }))}
          onPointerDown={(e) => e.stopPropagation()}
          onBlur={finishEdit}
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault();
              setEditing(null);
            }
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              e.preventDefault();
              finishEdit();
            }
          }}
          aria-label="Edit object text"
        />
      )}
      <div className="canvas-controls" onPointerDown={(e) => e.stopPropagation()}>
        <div className="control-group">
          <IconButton
            icon={Undo2}
            label="Undo (Ctrl+Z)"
            disabled={!canEdit || !undoState.undo}
            onClick={() => live.current?.undo.undo()}
          />
          <IconButton
            icon={Redo2}
            label="Redo (Ctrl+Shift+Z)"
            disabled={!canEdit || !undoState.redo}
            onClick={() => live.current?.undo.redo()}
          />
        </div>
        <div className="control-group zoom">
          <IconButton icon={Minus} label="Zoom out" onClick={() => changeZoom(0.8)} />
          <button
            className="zoom-number"
            onClick={() => setViewport((v) => ({ ...v, k: 1 }))}
            title="Reset zoom"
          >
            {Math.round(k * 100)}%
          </button>
          <IconButton icon={Plus} label="Zoom in" onClick={() => changeZoom(1.25)} />
          <span className="mini-divider" />
          <IconButton icon={Maximize} label="Fit to board (0)" onClick={() => fit()} />
        </div>
        <div className="control-group shortcut-control">
          <IconButton icon={Keyboard} label="Keyboard shortcuts" onClick={() => setHelp(!help)} />
        </div>
      </div>
      {help && (
        <div className="shortcut-pop" onPointerDown={(e) => e.stopPropagation()}>
          <strong>Keyboard shortcuts</strong>
          {[
            ['Select', 'V'],
            ['Pan', 'H / Space'],
            ['Sticky', 'N'],
            ['Text', 'T'],
            ['Shape', 'R / O'],
            ['Connector', 'C'],
            ['Frame', 'F'],
            ['Multi-select', 'Shift + click / drag'],
            ['Undo', 'Ctrl / Cmd + Z'],
            ['Fit board', '0'],
          ].map(([a, b]) => (
            <div key={a}>
              <span>{a}</span>
              <kbd>{b}</kbd>
            </div>
          ))}
        </div>
      )}
      {objects.length > 0 && (
        <div
          className="minimap"
          onPointerDown={(e) => {
            e.stopPropagation();
            const r = e.currentTarget.getBoundingClientRect(),
              b = allBounds;
            const x = b.x + ((e.clientX - r.left) / r.width) * b.w,
              y = b.y + ((e.clientY - r.top) / r.height) * b.h;
            setViewport((v) => ({
              ...v,
              x: size.current.w / 2 - x * v.k,
              y: size.current.h / 2 - y * v.k,
            }));
          }}
          title="Click to navigate board"
        >
          <svg
            viewBox={`${allBounds.x} ${allBounds.y} ${allBounds.w} ${allBounds.h}`}
            preserveAspectRatio="none"
          >
            {miniPaths.map(([color, d]) => (
              <path key={color} d={d} fill={color} stroke="#b7b9ce" strokeWidth="1" />
            ))}
            <rect
              x={-viewport.x / k}
              y={-viewport.y / k}
              width={size.current.w / k}
              height={size.current.h / k}
              fill="#6351dd12"
              stroke="#6351dd"
              strokeWidth={Math.max(2, allBounds.w / 120)}
            />
          </svg>
        </div>
      )}
      <div className="canvas-info">
        <Layers size={14} />
        {objects.length.toLocaleString()} objects <span>·</span>{' '}
        <span>
          {canEdit ? 'Double-click to edit · Shift to select multiple' : 'Read-only view'}
        </span>
      </div>
    </div>
  );
});
