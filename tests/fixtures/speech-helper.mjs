#!/usr/bin/env node
// Stands in for the program that hears and speaks: whatever the microphone gives, it "hears" one sentence, once.
import { Buffer } from 'node:buffer'
import process from 'node:process'
import { createInterface } from 'node:readline'

const say = value => { process.stdout.write(JSON.stringify(value) + '\n') }
const tone = Buffer.alloc(24_000 * 2)
for (let at = 0; at < 24_000; at++) tone.writeInt16LE(Math.round(Math.sin(at / 12) * 6000), at * 2)
let heard = 0
say({ event: 'ready' })
createInterface({ input: process.stdin }).on('line', line => {
  const { op, id } = JSON.parse(line)
  if (op === 'speak') say({ id, rate: 24_000, pcm: tone.toString('base64') })
  if (op !== 'audio') return
  heard++
  if (heard === 5) say({ event: 'speech' })
  if (heard === 8) say({ event: 'partial', text: 'chào Dev' })
  if (heard === 12) say({ event: 'final', text: 'Chào Dev, nghe rõ không?' })
}).on('close', () => process.exit(0))
