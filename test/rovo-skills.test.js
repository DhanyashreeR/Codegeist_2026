import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { parse } from 'yaml'

const read = path => readFileSync(new URL('../' + path, import.meta.url), 'utf8')
const modules = parse(read('manifest.yml')).modules
const agent = modules['rovo:agent'].find(a => a.key === 'archiva-ai')
for (const key of ['archive-risk-advisor', 'knowledge-rescue', 'asset-lifecycle-advisor']) {
  test('Archiva AI can discover ' + key + ' with scoped tools', () => {
    const skill = modules['rovo:skill'].find(s => s.key === key)
    assert.ok(agent.skills.includes(key))
    const [, header, body] = read(skill.source.dir + '/SKILL.md').split(/^---\r?$/m)
    const meta = parse(header)
    assert.equal(meta.name, key)
    assert.deepEqual(meta['allowed-tools'].split(' '), skill.dependencies.tools)
    for (const tool of skill.dependencies.tools) {
      const action = modules.action.find(a => a.key === tool)
      assert.ok(body.includes(tool))
      assert.ok(agent.actions.includes(tool))
      assert.equal(action.actionVerb, key === 'knowledge-rescue' && tool === 'prepare-knowledge' ? 'CREATE' : 'GET')
    }
  })
}
