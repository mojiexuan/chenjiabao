// Offline signing only. No private key is sent to the host or written to a ZIP.
import { createPrivateKey, createPublicKey, sign } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

export function signPlugin(bytes, key) {
  if (key.asymmetricKeyType !== 'ed25519' || key.type !== 'private') throw Error('需要 Ed25519 私钥')
  if (bytes.length < 22 || bytes.readUInt32LE(bytes.length-22) !== 0x06054b50 || bytes.readUInt16LE(bytes.length-2)) {
    throw Error('请使用不带注释的原始 ZIP')
  }
  const message = Buffer.concat([Buffer.from('chenjiabao/plugin/v1\0'), bytes])
  const comment = Buffer.from('mjx-ed25519-v1:' + sign(null,message,key).toString('hex'))
  const archive = Buffer.concat([bytes,comment])
  if (archive.length > 96*1024) throw Error('签名后超过 96 KiB')
  archive.writeUInt16LE(comment.length, bytes.length-2)
  return archive
}

export function publicHex(key) {
  const {x} = createPublicKey(key).export({format:'jwk'})
  return Buffer.from(x,'base64url').toString('hex')
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [, , keyPath, input, output] = process.argv
  if (!keyPath || !input || !output) throw Error('node scripts/sign-plugin.mjs private.pem input.zip signed.zip')
  const key = createPrivateKey(readFileSync(keyPath))
  writeFileSync(output, signPlugin(readFileSync(input),key),{flag:'wx'})
  console.log('CMS_PLUGIN_PUBLIC_KEYS=' + publicHex(key))
}
