import postgres from "postgres";
import {readFile} from "node:fs/promises";
if(!process.env.DATABASE_URL)throw Error("Set DATABASE_URL to the intended preview branch.");
const db=postgres(process.env.DATABASE_URL,{max:1,prepare:false});
try{
 await db.begin(async tx=>{
  await tx`select pg_advisory_xact_lock(784930201)`;
  await tx.unsafe(await readFile(new URL("../db/001.sql",import.meta.url),"utf8"));
 });
 console.log("Additive Nightiex migration complete.");
}finally{await db.end();}