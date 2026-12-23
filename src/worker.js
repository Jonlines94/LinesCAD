// Geometry worker: owns the OpenCascade kernel so rebuilds never block the UI.
// Messages in:  {type:'rebuild', id, doc}  {type:'export', id, doc, format}
// Messages out: {type:'ready'} {type:'fatal', error} {type:'rebuilt', id, ...} {type:'exported', id, data} {type:'error', id, error}
import opencascade from 'replicad-opencascadejs';
import * as R from 'replicad';
import { createBuilder } from './core/build.js';

let B = null;
let meshKey = null;

async function init() {
  const base = new URL('./', self.location.href);
  const [wasm, font] = await Promise.all([
    fetch(new URL('replicad_single.wasm', base)).then((r) => { if (!r.ok) throw new Error('wasm ' + r.status); return r.arrayBuffer(); }),
    fetch(new URL('DejaVuSans-Bold.ttf', base)).then((r) => { if (!r.ok) throw new Error('font ' + r.status); return r.arrayBuffer(); }),
  ]);
  const OC = await opencascade({ wasmBinary: wasm, print: () => {}, printErr: () => {} });
  R.setOC(OC);
  await R.loadFont(font, 'default');
  B = createBuilder(R, { oc: OC });
}

const ready = init().then(
  () => self.postMessage({ type: 'ready' }),
  (e) => { self.postMessage({ type: 'fatal', error: String(e && e.message || e) }); throw e; },
);

async function rebuildMsg(msg) {
  const t0 = performance.now();
  await B.prepare(msg.doc);
  const { body, results, sketches, key, reused, params, paramErrors } = B.rebuild(msg.doc);
  const tRebuild = performance.now() - t0;
  const transfer = [];
  const sk = {};
  for (const [id, s] of Object.entries(sketches)) {
    sk[id] = {
      frame: s.frame,
      shapes: s.shapes.map((x) => {
        const lines = new Float32Array(x.lines);
        transfer.push(lines.buffer);
        const allLines = x.allLines ? new Float32Array(x.allLines) : undefined;
        if (allLines) transfer.push(allLines.buffer);
        return { id: x.id, lines, allLines, error: x.error };
      }),
      dof: s.dof, imprint: !!s.imprint, openEnds: s.openEnds,
      cells: (s.cells || []).map((c) => { const tris = new Float32Array(c.tris); transfer.push(tris.buffer); return { tris, c: c.c, area: c.area, drawn: c.drawn }; }),
    };
  }
  let mesh = null, meshSame = false;
  const bodyKey = body ? key : 'empty';
  if (msg.mesh === false) meshSame = true; // status-only rebuild: caller keeps its current mesh
  else if (body && bodyKey === meshKey && !msg.forceMesh) meshSame = true;
  else if (body) {
    try {
      mesh = B.meshBody(body);
      try { mesh.touching = B.touchingParts(body); } catch { mesh.touching = []; }
      transfer.push(mesh.vertices.buffer, mesh.normals.buffer, mesh.triangles.buffer, mesh.lines.buffer);
    } catch (e) {
      mesh = null;
    }
  }
  if (msg.mesh !== false) meshKey = bodyKey;
  self.postMessage({ type: 'rebuilt', id: msg.id, results, params, paramErrors, sketches: sk, mesh, meshSame, empty: msg.mesh !== false && !body, key, reused, ms: Math.round(performance.now() - t0), rebuildMs: Math.round(tRebuild) }, transfer);
}

async function exportMsg(msg) {
  await B.prepare(msg.doc);
  const { body } = B.rebuild(msg.doc);
  if (!body) throw new Error('There is no body to export');
  let data;
  const o = { body: msg.body, names: msg.names };
  if (msg.format === 'stl') data = B.exportSTL(body, o);
  else if (msg.format === '3mf') data = B.export3MF(body, o);
  else if (msg.format === 'step') data = await B.exportSTEP(body, o);
  else throw new Error('Unknown export format ' + msg.format);
  self.postMessage({ type: 'exported', id: msg.id, data }, [data]);
}

self.onmessage = async (ev) => {
  const msg = ev.data;
  try {
    await ready;
    if (msg.type === 'rebuild') await rebuildMsg(msg);
    else if (msg.type === 'export') await exportMsg(msg);
    else if (msg.type === 'interference') {
      await B.prepare(msg.doc);
      const { body } = B.rebuild(msg.doc);
      self.postMessage({ type: 'interference', id: msg.id, result: body ? B.interference(body) : { count: 0, clashes: [] } });
    }
  } catch (e) {
    self.postMessage({ type: 'error', id: msg.id, error: String(e && e.message || e) });
  }
};
