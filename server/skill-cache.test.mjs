import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { SkillManager } from './src/skillManager.js'

test('skill scans reuse parsed files and pick up edits, additions and removals', async t => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'hig-skill-test-'))
  t.after(() => fs.rmSync(dir, {recursive:true, force:true}))
  const file = path.join(dir, 'sample.md')
  fs.writeFileSync(file, 'sample')
  const manager = new SkillManager(dir)
  const [first] = manager.listSkills()
  first.targets.length = 0
  const read = t.mock.method(fs, 'readFileSync')
  assert.ok(manager.getSkill(first.id).targets.length)
  assert.equal(read.mock.callCount(), 0)
  read.mock.restore()
  fs.writeFileSync(file, 'second version')
  fs.mkdirSync(path.join(dir, 'nested'))
  fs.writeFileSync(path.join(dir, 'nested', 'SKILL.md'), 'nested sample')
  assert.equal(manager.getSkill(first.id).raw, 'second version')
  assert.equal(manager.getSkill('nested').filename, 'nested/SKILL.md')
  const scan = t.mock.method(manager, 'listSkills')
  await manager.compileForGeneration({skillRefs:[{skillId:first.id},{skillId:'nested'}]})
  assert.equal(scan.mock.callCount(), 1)
  fs.unlinkSync(file)
  assert.equal(manager.getSkill(first.id), null)
  assert.equal(manager.cache.size, 1)
})
