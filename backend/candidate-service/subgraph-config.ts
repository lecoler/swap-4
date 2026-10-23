import { readFile } from 'node:fs/promises';
import { validateKeys } from '../graph/key-config.mjs';
import { createGraphKeyReader } from '../graph/key-pool.mjs';
import { readGraph } from '../graph/query.mjs';
import { SubgraphBackground } from './subgraph-background';
import type { Reporter } from './diagnostics';

export async function configuredSubgraphs(report:Reporter){
  // The same public alias table as the existing proxy; no caller-controlled URL/ID.
  const text=await readFile(new URL('./subgraphs.conf',import.meta.url),'utf8');
  const ids=new Map<string,string>();
  for(const match of text.matchAll(/^\s*(\/graph\/[\w/-]+)\s+([A-Za-z0-9]{32,64});/gm))ids.set(match[1],match[2]);
  let keys:readonly string[];
  try{keys=validateKeys((process.env.GRAPH_API_KEYS??'').split(',').map(v=>v.trim()));}
  catch{throw Error('CANDIDATE_GRAPH_CONFIGURATION_REQUIRED');}
  const config={version:1,revision:'startup',keys};
  const read=createGraphKeyReader({store:{get:async()=>config},read:readGraph});
  return new SubgraphBackground(ids,read,report);
}
