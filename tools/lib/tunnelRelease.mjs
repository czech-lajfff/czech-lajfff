import { EDGE, WAY } from '../../src/data/roadCodec.mjs';
import { ringBores } from './ringTunnels.mjs';

export const RING_TUBE_IDS = ringBores.map((ways) => ways[0]);

function wayAt(graph, index) {
  return Object.fromEntries(Object.entries(graph.ways).map(([key, values]) => [key, values[index]]));
}

function edgeShape(graph, edge) {
  return Array.from(graph.shape.subarray(2 * graph.edges.shapeStart[edge], 2 * graph.edges.shapeStart[edge + 1]));
}

function edgeTunnel(graph, edge) {
  return graph.tunnels?.get(edge);
}

function edgeSnapshot(graph, edge) {
  return {
    a: graph.edges.a[edge],
    b: graph.edges.b[edge],
    way: graph.ways.id[graph.edges.way[edge]],
    flags: graph.edges.flags[edge],
    shape: edgeShape(graph, edge),
    tunnel: edgeTunnel(graph, edge) ?? null,
  };
}

function waySnapshot(graph, index) {
  const way = wayAt(graph, index);
  return {
    cls: way.cls, lanes: way.lanes, speed: way.speed, limit: way.limit,
    w: way.w, flags: way.flags, surf: way.surf,
    name: way.name < 0 ? '' : graph.names[way.name],
  };
}

function canArrive(graph, edge, node) {
  return (graph.edges.b[edge] === node && graph.edges.flags[edge] & EDGE.CAR_F) ||
    (graph.edges.a[edge] === node && graph.edges.flags[edge] & EDGE.CAR_B);
}

function canLeave(graph, edge, node) {
  return (graph.edges.a[edge] === node && graph.edges.flags[edge] & EDGE.CAR_F) ||
    (graph.edges.b[edge] === node && graph.edges.flags[edge] & EDGE.CAR_B);
}

/**
 * Keep every already-published edge, node and way record at its original index.
 * Way-table indexes may be remapped when new OSM ids are inserted in id order;
 * edge indexes are the persistent references used by saves and challenge data.
 */
export function assertPreservesRoadGraph(base, published) {
  if (published.edges.a.length < base.edges.a.length) throw new Error('Z grafu zmizely původní hrany');
  if (published.nodes.x.length < base.nodes.x.length) throw new Error('Z grafu zmizely původní uzly');

  for (let index = 0; index < base.nodes.x.length; index++) {
    if (published.nodes.x[index] !== base.nodes.x[index] || published.nodes.z[index] !== base.nodes.z[index] ||
        published.nodes.flags[index] !== base.nodes.flags[index])
      throw new Error(`Změněný původní uzel grafu ${index}`);
  }

  const publishedWays = new Map(Array.from(published.ways.id, (id, index) => [id, index]));
  for (let index = 0; index < base.ways.id.length; index++) {
    const id = base.ways.id[index], nextIndex = publishedWays.get(id);
    if (nextIndex === undefined) throw new Error(`Chybí původní silniční cesta ${id}`);
    const previous = waySnapshot(base, index), next = waySnapshot(published, nextIndex);
    for (const key of Object.keys(previous))
      if (next[key] !== previous[key]) throw new Error(`Změněný atribut ${key} původní cesty ${id}`);
  }

  for (let edge = 0; edge < base.edges.a.length; edge++) {
    const previous = edgeSnapshot(base, edge), next = edgeSnapshot(published, edge);
    if (JSON.stringify(next) !== JSON.stringify(previous))
      throw new Error(`Původní hrana ${edge} (${previous.way}) se změnila nebo posunula`);
  }
}

/** Validate the four audited, one-way Strahov/Mrázovka bores without constraining other releases. */
export function assertRingTunnelRelease(published, priorTubeIds = []) {
  const expectedWays = new Map();
  for (const chain of ringBores) for (const id of chain) expectedWays.set(id, chain[0]);
  const expectedTubes = new Set([...priorTubeIds, ...RING_TUBE_IDS]);
  const foundWays = new Set();
  const foundTubes = new Set();

  for (const [edge, span] of published.tunnels ?? []) {
    if (!expectedTubes.has(span.tube)) throw new Error(`Nevyžádaný tubus ${span.tube}`);
    if (!RING_TUBE_IDS.includes(span.tube)) continue;
    const way = published.edges.way[edge];
    const id = published.ways.id[way];
    if (expectedWays.get(id) !== span.tube) throw new Error(`Hrana ${id} je v nesprávném tubusu ${span.tube}`);
    const flags = published.edges.flags[edge];
    if ((flags & (EDGE.CAR_F | EDGE.CAR_B | EDGE.BIKE_F | EDGE.BIKE_B | EDGE.FOOT)) !== EDGE.CAR_F)
      throw new Error(`Hrana ${id} nemá původní jednosměrný automobilový přístup`);
    if (published.ways.speed[way] !== 70 || published.ways.limit[way] !== 70 || !(published.ways.flags[way] & WAY.AI))
      throw new Error(`Hrana ${id} změnila rychlost nebo nepovoluje AI`);
    if (!(span.s1 > span.s0) || ![span.y0, span.y1, span.g0, span.g1].every(Number.isFinite))
      throw new Error(`Neplatný profil OSM way ${id}`);
    foundWays.add(id);
    foundTubes.add(span.tube);
  }

  for (const id of expectedWays.keys()) if (!foundWays.has(id)) throw new Error(`Vydaná trouba neobsahuje OSM way ${id}`);
  for (const id of RING_TUBE_IDS) if (!foundTubes.has(id)) throw new Error(`Chybí jednosměrný tubus ${id}`);
}

/** Merge only profile edges from an independently built excerpt onto any released road graph. Returns the encodeRoads input. */
export function mergeTunnelGraph(base, fragment) {
  if (!fragment.tunnels?.size) throw new Error('Výřez bez profilovaných tunelů');

  const nodes = Array.from(base.nodes.x, (_, index) => ({
    x: base.nodes.x[index], z: base.nodes.z[index], flags: base.nodes.flags[index],
  }));
  const names = [...base.names];
  const nameIndex = new Map(names.map((name, index) => [name, index]));
  const waysById = new Map(Array.from(base.ways.id, (id, index) => [id, { ...wayAt(base, index), id }]));
  const incomingWays = new Set([...fragment.tunnels.keys()].map((edge) => fragment.ways.id[fragment.edges.way[edge]]));

  for (const id of incomingWays) {
    if (base.tunnels && [...base.tunnels.keys()].some((edge) => base.ways.id[base.edges.way[edge]] === id))
      throw new Error(`Profilovaná cesta ${id} už je vydaná`);
    const edge = [...fragment.tunnels.keys()].find((index) => fragment.ways.id[fragment.edges.way[index]] === id);
    const sourceWay = wayAt(fragment, fragment.edges.way[edge]);
    const sourceName = sourceWay.name < 0 ? '' : fragment.names[sourceWay.name];
    const previous = waysById.get(id);
    if (previous) {
      const previousName = previous.name < 0 ? '' : names[previous.name];
      if (JSON.stringify({ ...sourceWay, name: sourceName }) !== JSON.stringify({ ...previous, name: previousName }))
        throw new Error(`Změněné atributy již existující OSM cesty ${id}`);
      continue;
    }
    if (sourceName && !nameIndex.has(sourceName)) {
      nameIndex.set(sourceName, names.length);
      names.push(sourceName);
    }
    waysById.set(id, { ...sourceWay, id, name: sourceName ? nameIndex.get(sourceName) : -1 });
  }

  const ways = [...waysById.values()].sort((a, b) => a.id - b.id);
  for (let index = 1; index < ways.length; index++)
    if (ways[index - 1].id >= ways[index].id) throw new Error('OSM ID cest nejsou jedinečná');
  const wayIndex = new Map(ways.map((way, index) => [way.id, index]));

  const oldEdges = Array.from(base.edges.a, (_, edge) => {
    const snapshot = edgeSnapshot(base, edge);
    return {
      a: snapshot.a, b: snapshot.b, way: wayIndex.get(snapshot.way), flags: snapshot.flags,
      tunnel: snapshot.tunnel ?? undefined, shape: snapshot.shape,
    };
  });
  const tunnelNodes = new Map();
  for (const [edge] of fragment.tunnels) {
    for (const node of [fragment.edges.a[edge], fragment.edges.b[edge]]) {
      if (!tunnelNodes.has(node)) tunnelNodes.set(node, []);
      tunnelNodes.get(node).push(edge);
    }
  }

  const nodeMap = new Map();
  const connectors = [];
  const mapNode = (node) => {
    const known = nodeMap.get(node);
    if (known !== undefined) return known;

    const surfaceWays = new Set();
    for (let edge = 0; edge < fragment.edges.a.length; edge++) {
      if (fragment.tunnels?.has(edge)) continue;
      if (fragment.edges.a[edge] === node || fragment.edges.b[edge] === node)
        surfaceWays.add(fragment.ways.id[fragment.edges.way[edge]]);
    }
    const portEdges = tunnelNodes.get(node) ?? [];
    if (!portEdges.length) throw new Error(`Tunelová cesta nemá navazující uzel ${node}`);

    let baseNode;
    let surfaceArrives = false, surfaceLeaves = false;
    if (surfaceWays.size) {
      const matches = new Map();
      for (let edge = 0; edge < base.edges.a.length; edge++) {
        const id = base.ways.id[base.edges.way[edge]];
        if (!surfaceWays.has(id)) continue;
        for (const candidate of [base.edges.a[edge], base.edges.b[edge]]) {
          if (base.nodes.x[candidate] !== fragment.nodes.x[node] || base.nodes.z[candidate] !== fragment.nodes.z[node]) continue;
          if (!matches.has(candidate)) matches.set(candidate, new Set());
          matches.get(candidate).add(id);
          if (canArrive(base, edge, candidate)) surfaceArrives = true;
          if (canLeave(base, edge, candidate)) surfaceLeaves = true;
        }
      }
      if (matches.size !== 1 || [...matches.values()][0].size !== surfaceWays.size)
        throw new Error(`Změněná identita povrchového napojení v uzlu ${node}`);
      baseNode = [...matches.keys()][0];
    }

    const tunnelArrives = portEdges.some((edge) => canArrive(fragment, edge, node));
    const tunnelLeaves = portEdges.some((edge) => canLeave(fragment, edge, node));
    if (surfaceWays.size) {
      if ((tunnelLeaves && !surfaceArrives) || (tunnelArrives && !surfaceLeaves))
        throw new Error(`Neprůjezdné povrchové napojení v uzlu ${node}`);
    } else {
      const tubes = new Set(portEdges.map((edge) => fragment.tunnels.get(edge).tube));
      if (tubes.size !== 1 || !tunnelArrives || !tunnelLeaves)
        throw new Error(`Slepý portál bez veřejného povrchového napojení ${node}`);
    }

    // A tunnel endpoint is duplicated so its connector and all tunnel edges can be appended
    // after the sorted main-graph edges without renumbering any existing edge.
    const clone = nodes.length;
    nodes.push(surfaceWays.size
      ? { x: base.nodes.x[baseNode], z: base.nodes.z[baseNode], flags: base.nodes.flags[baseNode] }
      : { x: fragment.nodes.x[node], z: fragment.nodes.z[node], flags: fragment.nodes.flags[node] });
    nodeMap.set(node, clone);
    if (surfaceWays.size) {
      const flags = (tunnelLeaves ? EDGE.CAR_B : 0) | (tunnelArrives ? EDGE.CAR_F : 0);
      const firstEdge = portEdges[0];
      connectors.push({
        a: clone, b: baseNode,
        way: wayIndex.get(fragment.ways.id[fragment.edges.way[firstEdge]]),
        flags, shape: [],
      });
    }
    return clone;
  };

  for (const node of tunnelNodes.keys()) mapNode(node);
  const additions = [...connectors];
  for (const [edge, tunnel] of fragment.tunnels) {
    additions.push({
      a: nodeMap.get(fragment.edges.a[edge]),
      b: nodeMap.get(fragment.edges.b[edge]),
      way: wayIndex.get(fragment.ways.id[fragment.edges.way[edge]]),
      flags: fragment.edges.flags[edge], tunnel,
      shape: edgeShape(fragment, edge),
    });
  }
  additions.sort((a, b) => a.a - b.a || a.b - b.b || a.way - b.way);

  return { names, ways, nodes, edges: [...oldEdges, ...additions] };
}

/** Kontrola zapsaného grafu proti výchozímu */
export function assertAppended(base, published, additions) {
  assertPreservesRoadGraph(base, published);
  for (let index = 1; index < published.edges.a.length; index++)
    if (published.edges.a[index - 1] > published.edges.a[index]) throw new Error('Připojené hrany nejsou seřazené podle uzlu a');
  if (published.edges.a.length !== base.edges.a.length + additions)
    throw new Error('Počet připojených hran nesouhlasí');
}
