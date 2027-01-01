import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { checkSkillMirrors } from './skill-mirror';

const roots: string[] = [];

function buildRoot(files: Record<string, string>): string {
  const root = mkdtempSync(join(tmpdir(), 'skill-mirror-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(join(root, dirname(path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('checkSkillMirrors', () => {
  it('reports a mirror that differs from its command', () => {
    const root = buildRoot({
      '.claude/commands/prototype.md': 'new rules\n',
      '.agents/skills/prototype/SKILL.md': 'old rules\n',
    });

    expect(checkSkillMirrors(root).findings).toEqual([
      expect.objectContaining({ rule: 'skill-mirror', file: '.agents/skills/prototype/SKILL.md' }),
    ]);
  });

  it('reports a command with no mirror', () => {
    const root = buildRoot({ '.claude/commands/prototype.md': 'rules\n' });

    expect(checkSkillMirrors(root).findings).toEqual([
      expect.objectContaining({ file: '.claude/commands/prototype.md' }),
    ]);
  });

  it('accepts identical pairs and a skill that has no command', () => {
    const root = buildRoot({
      '.claude/commands/prototype.md': 'rules\n',
      '.agents/skills/prototype/SKILL.md': 'rules\n',
      '.agents/skills/enter-worktree/SKILL.md': 'codex only\n',
    });

    const result = checkSkillMirrors(root);

    expect(result.findings).toEqual([]);
    expect(result.scannedTargets).toBe(1);
  });

  it('scans nothing when there is no commands folder, so the CLI zero-target guard fires', () => {
    expect(checkSkillMirrors(buildRoot({})).scannedTargets).toBe(0);
  });
});
