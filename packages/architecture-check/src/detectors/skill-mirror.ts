import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Finding, ScanResult } from '../model';

const RULE = 'skill-mirror';
const COMMANDS_DIR = '.claude/commands';
const MIRRORS_DIR = '.agents/skills';
const REGENERATE = 'run `bash scripts/codex-skill.sh` and commit the result';

/**
 * Codex reads `.agents/skills/<name>/SKILL.md`, a copy of `.claude/commands/<name>.md`. A command
 * edited without regenerating its copy leaves two agents following two different workflows.
 * A skill with no command (Codex-only or vendored) is not a mirror and is not checked.
 */
export function checkSkillMirrors(rootDir: string): ScanResult {
  const commandsDir = join(rootDir, COMMANDS_DIR);
  const commands = existsSync(commandsDir)
    ? readdirSync(commandsDir).filter((file) => file.endsWith('.md'))
    : [];

  const findings: Finding[] = commands.flatMap((file) => {
    const name = file.slice(0, -'.md'.length);
    const mirror = `${MIRRORS_DIR}/${name}/SKILL.md`;
    const mirrorPath = join(rootDir, mirror);
    if (!existsSync(mirrorPath)) {
      return [
        {
          rule: RULE,
          file: `${COMMANDS_DIR}/${file}`,
          line: 1,
          message: `No Codex mirror at ${mirror}: ${REGENERATE}.`,
        },
      ];
    }
    if (readFileSync(mirrorPath).equals(readFileSync(join(commandsDir, file)))) return [];
    return [
      {
        rule: RULE,
        file: mirror,
        line: 1,
        message: `Differs from ${COMMANDS_DIR}/${file}: edit the command, then ${REGENERATE}.`,
      },
    ];
  });

  return { rule: RULE, scannedTargets: commands.length, findings };
}
