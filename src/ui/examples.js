// Built-in example designs shown on the welcome screen. Each is a normal LinesCAD doc, so they
// double as a tour of the features (parameters, shell, loft, patterns, engraving).
const P = (name, offset = 0) => ({ type: 'std', name, offset });

export const EXAMPLES = [
  {
    id: 'box',
    name: 'Parametric storage box',
    blurb: 'Change W, D, H or wall in Parameters and everything follows.',
    doc: {
      params: [
        { name: 'W', expr: '80', comment: 'outside width' },
        { name: 'D', expr: '50', comment: 'outside depth' },
        { name: 'H', expr: '35', comment: 'height' },
        { name: 'wall', expr: '2', comment: 'wall thickness' },
        { name: 'r', expr: 'min(W, D) / 8', comment: 'corner radius' },
      ],
      features: [
        { id: 'kbox', type: 'sketch', name: 'Base', plane: P('XY'), shapes: [{ id: 'sb1', kind: 'rect', op: 'add', cx: 0, cy: 0, w: 'W', h: 'D', r: 'r', angle: 0 }] },
        { id: 'ebox', type: 'extrude', name: 'Body', sketch: 'kbox', distance: 'H', direction: 'normal', extent: 'distance', op: 'join' },
        { id: 'shbox', type: 'shell', name: 'Hollow', thickness: 'wall', faces: [{ p: [0, 0, 35], n: [0, 0, 1] }] },
        { id: 'kdiv', type: 'sketch', name: 'Divider', plane: P('XY'), shapes: [{ id: 'sb2', kind: 'rect', op: 'add', cx: 0, cy: 0, w: 'wall', h: 'D - wall', r: 0, angle: 0 }] },
        { id: 'ediv', type: 'extrude', name: 'Divider wall', sketch: 'kdiv', distance: 'H * 0.7', direction: 'normal', extent: 'distance', op: 'join' },
      ],
      rollback: null,
    },
  },
  {
    id: 'vase',
    name: 'Lofted vase',
    blurb: 'Lofts through offset sketches; a second, smaller loft hollows it out.',
    doc: {
      params: [{ name: 'height', expr: '90' }, { name: 'wall', expr: '1.6' }],
      features: [
        { id: 'kv1', type: 'sketch', name: 'Foot', plane: P('XY'), shapes: [{ id: 'v1', kind: 'circle', op: 'add', cx: 0, cy: 0, d: 56 }] },
        { id: 'kv2', type: 'sketch', name: 'Belly', plane: P('XY', 'height * 0.45'), shapes: [{ id: 'v2', kind: 'polygon', op: 'add', cx: 0, cy: 0, d: 84, sides: 6, angle: 30 }] },
        { id: 'kv3', type: 'sketch', name: 'Neck', plane: P('XY', 'height'), shapes: [{ id: 'v3', kind: 'polygon', op: 'add', cx: 0, cy: 0, d: 52, sides: 6, angle: 0 }] },
        { id: 'lv', type: 'loft', name: 'Vase body', sketches: ['kv1', 'kv2', 'kv3'], ruled: false, op: 'join' },
        { id: 'ki1', type: 'sketch', name: 'Inner foot', plane: P('XY', 'wall'), shapes: [{ id: 'i1', kind: 'circle', op: 'add', cx: 0, cy: 0, d: '56 - 2*wall' }] },
        { id: 'ki2', type: 'sketch', name: 'Inner belly', plane: P('XY', 'height * 0.45'), shapes: [{ id: 'i2', kind: 'polygon', op: 'add', cx: 0, cy: 0, d: '84 - 2.3*wall', sides: 6, angle: 30 }] },
        { id: 'ki3', type: 'sketch', name: 'Inner neck', plane: P('XY', 'height + 1'), shapes: [{ id: 'i3', kind: 'polygon', op: 'add', cx: 0, cy: 0, d: '52 - 2.3*wall', sides: 6, angle: 0 }] },
        { id: 'li', type: 'loft', name: 'Hollow', sketches: ['ki1', 'ki2', 'ki3'], ruled: false, op: 'cut' },
      ],
      rollback: null,
    },
    appearance: { color: '#7fb3d5' },
  },
  {
    id: 'coaster',
    name: 'Engraved coaster',
    blurb: 'Cylinder, circular hole pattern and engraved text.',
    doc: {
      params: [{ name: 'dia', expr: '95' }, { name: 't', expr: '5' }],
      features: [
        { id: 'pc', type: 'primitive', name: 'Disc', shape: 'cylinder', dia: 'dia', h: 't', w: 20, d: 20, position: [0, 0, 0], op: 'join' },
        { id: 'kc1', type: 'sketch', name: 'Pattern', plane: P('XY', 't'), shapes: [
          { id: 'c1', kind: 'circle', op: 'add', cx: 'dia * 0.36', cy: 0, d: 7, pattern: { type: 'circular', count: 12, angle: 360, ox: 0, oy: 0 } },
          { id: 'c2', kind: 'text', op: 'add', cx: 0, cy: 0, text: 'LINES', size: 12, angle: 0, pattern: { type: 'none' } },
        ] },
        { id: 'ec1', type: 'extrude', name: 'Engrave', sketch: 'kc1', distance: 1.2, direction: 'reverse', extent: 'distance', op: 'cut' },
        { id: 'fc', type: 'chamfer', name: 'Edge break', radius: 0.6, target: 'edges', edges: [{ p: [-47.5, 0, 0] }] },
      ],
      rollback: null,
    },
    appearance: { color: '#d9a066' },
  },
  {
    id: 'bracket',
    name: 'Shelf bracket',
    blurb: 'L-profile extruded symmetrically, with mounting holes cut through.',
    doc: {
      params: [{ name: 'len', expr: '50' }, { name: 'thick', expr: '4' }, { name: 'width', expr: '30' }, { name: 'hole', expr: '5' }],
      features: [
        { id: 'kb1', type: 'sketch', name: 'Profile', plane: P('XZ'), shapes: [{ id: 'b1', kind: 'poly', op: 'add', points: [[0, 0], ['len', 0], ['len', 'thick'], ['thick', 'thick'], ['thick', 'len * 0.8'], [0, 'len * 0.8']] }] },
        { id: 'eb1', type: 'extrude', name: 'Bracket', sketch: 'kb1', distance: 'width', direction: 'symmetric', extent: 'distance', op: 'join' },
        { id: 'kb2', type: 'sketch', name: 'Shelf holes', plane: P('XY', 'thick'), shapes: [{ id: 'b2', kind: 'circle', op: 'add', cx: 'len * 0.6', cy: 0, d: 'hole' }] },
        { id: 'eb2', type: 'extrude', name: 'Shelf hole', sketch: 'kb2', distance: 10, direction: 'normal', extent: 'all', op: 'cut' },
        { id: 'kb3', type: 'sketch', name: 'Wall holes', plane: P('YZ', 0), shapes: [{ id: 'b3', kind: 'slot', op: 'add', cx: 0, cy: 'len * 0.5', len: 12, w: 'hole', angle: 90 }] },
        { id: 'eb3', type: 'extrude', name: 'Wall slot', sketch: 'kb3', distance: 10, direction: 'normal', extent: 'all', op: 'cut' },
        { id: 'fb', type: 'fillet', name: 'Inside fillet', radius: 3, target: 'edges', edges: [{ p: [4, 0, 4] }] },
      ],
      rollback: null,
    },
    appearance: { color: '#9aa6b2' },
  },
];
