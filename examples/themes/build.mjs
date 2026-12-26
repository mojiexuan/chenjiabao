// Deterministic ZIP32 example. Run from any working directory with Node 24.
import { readFileSync, writeFileSync } from 'node:fs'
import { zipFiles } from '../plugins/zip.mjs'

const source = readFileSync(new URL('./theme.json', import.meta.url))
writeFileSync(new URL('./indigo.zip', import.meta.url), zipFiles([['theme.json', source]]))
