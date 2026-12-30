import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { copyFile, mkdir, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { t } from '../../shared/i18n';
import { UserError } from '../core/errors';

export type OfficeProgram = 'powerpoint' | 'libreoffice';
export interface OfficeInstall { kind: OfficeProgram; path: string }
/** Exactly what is started: a program and a list of arguments, never a command line. */
export interface OfficeCommand { file: string; args: string[]; env: Record<string, string> }

const LIMIT_MS = 120_000;

/** Looks at the standard places only. The search path is not used: anything could have been put there. */
export function findOffice(platform = process.platform, env = process.env, exists: (p: string) => boolean = existsSync, list: (p: string) => string[] = (p) => { try { return readdirSync(p); } catch { return []; } }): OfficeInstall | null {
  const first = (kind: OfficeProgram, paths: string[]): OfficeInstall | null => { const path = paths.find(exists); return path ? { kind, path } : null; };
  if (platform === 'win32') {
    const roots = [env.ProgramW6432 ?? env.ProgramFiles, env['ProgramFiles(x86)']].filter((r): r is string => !!r);
    const office = roots.flatMap((r) => ['root\\Office16', 'Office16', 'Office15', 'Office14'].map((v) => `${r}\\Microsoft Office\\${v}\\POWERPNT.EXE`));
    return first('powerpoint', office) ?? first('libreoffice', roots.map((r) => `${r}\\LibreOffice\\program\\soffice.exe`));
  }
  if (platform === 'darwin') return first('libreoffice', ['/Applications/LibreOffice.app/Contents/MacOS/soffice']);
  return first('libreoffice', ['/usr/bin/soffice', '/usr/bin/libreoffice', '/usr/lib/libreoffice/program/soffice', ...list('/opt').filter((d) => /^libreoffice[\d.]*$/.test(d)).map((d) => `/opt/${d}/program/soffice`), '/snap/bin/libreoffice']);
}

/** A fresh profile in which a document can neither run macros nor load anything from elsewhere. ("DisableActiveContent" would also switch off charts.) */
export const LIBREOFFICE_PROFILE = `<?xml version="1.0" encoding="UTF-8"?>
<oor:items xmlns:oor="http://openoffice.org/2001/registry" xmlns:xs="http://www.w3.org/2001/XMLSchema" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="MacroSecurityLevel" oor:op="fuse"><value>3</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="DisableMacrosExecution" oor:op="fuse"><value>true</value></prop></item>
<item oor:path="/org.openoffice.Office.Common/Security/Scripting"><prop oor:name="BlockUntrustedRefererLinks" oor:op="fuse"><value>true</value></prop></item>
</oor:items>
`;
export function libreOfficeCommand(program: string, dir: string): OfficeCommand {
  return {
    file: program, env: {},
    args: ['--headless', '--invisible', '--norestore', '--nologo', '--nodefault', '--nolockcheck', '--nofirststartwizard', `-env:UserInstallation=${pathToFileURL(join(dir, 'profile')).href}`, '--convert-to', 'pdf:impress_pdf_Export', '--outdir', dir, join(dir, 'slides.pptx')],
  };
}

/** Never changes: file names reach it through the environment, so nothing in them can become part of the script. */
export const POWERPOINT_SCRIPT = `$ErrorActionPreference = 'Stop'
$before = @(Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { $_.Id })
$app = New-Object -ComObject PowerPoint.Application
$security = $app.AutomationSecurity
try {
  if ($before.Count -eq 0) { Get-Process -Name POWERPNT -ErrorAction SilentlyContinue | ForEach-Object { [Console]::Out.WriteLine('started ' + $_.Id) } }
  $app.AutomationSecurity = 3
  $deck = $app.Presentations.Open($env:CHANCEL_SOURCE, -1, 0, 0)
  try { $deck.SaveAs($env:CHANCEL_TARGET, 32) } finally { $deck.Close() }
} finally {
  $app.AutomationSecurity = $security
  if ($before.Count -eq 0) { $app.Quit() }
  [void][Runtime.InteropServices.Marshal]::ReleaseComObject($app)
}
`;
export function powerPointCommand(dir: string, systemRoot: string): OfficeCommand {
  return {
    file: `${systemRoot}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
    args: ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-EncodedCommand', Buffer.from(POWERPOINT_SCRIPT, 'utf16le').toString('base64')],
    env: { CHANCEL_SOURCE: join(dir, 'slides.pptx'), CHANCEL_TARGET: join(dir, 'slides.pdf') },
  };
}

const systemRoot = (): string => process.env.SystemRoot ?? 'C:\\Windows';
/** soffice.exe and PowerShell do their work in other processes, so the whole tree has to go. */
function endTree(child: ChildProcess, started: string[]): void {
  if (process.platform === 'win32') for (const pid of [String(child.pid), ...started]) spawn(`${systemRoot()}\\System32\\taskkill.exe`, ['/PID', pid, '/T', '/F'], { windowsHide: true, stdio: 'ignore' }).on('error', () => undefined);
  else if (child.pid) try { process.kill(-child.pid, 'SIGKILL'); } catch { /* already gone */ }
}

/** Turns a .pptx into a PDF with the installed program, inside `dir`. Resolves to the PDF's path. */
export async function convertToPdf(office: OfficeInstall, source: string, dir: string, signal: AbortSignal, limitMs = LIMIT_MS): Promise<string> {
  signal.throwIfAborted();
  // The copy has a plain name and is the only thing the program is shown.
  await copyFile(source, join(dir, 'slides.pptx'));
  if (office.kind === 'libreoffice') {
    await mkdir(join(dir, 'profile', 'user'), { recursive: true });
    await writeFile(join(dir, 'profile', 'user', 'registrymodifications.xcu'), LIBREOFFICE_PROFILE);
  }
  const c = office.kind === 'powerpoint' ? powerPointCommand(dir, systemRoot()) : libreOfficeCommand(office.path, dir);
  const child = spawn(c.file, c.args, { cwd: dir, env: { ...process.env, ...c.env }, windowsHide: true, shell: false, detached: process.platform !== 'win32', stdio: ['ignore', 'pipe', 'ignore'] });
  const started: string[] = [];
  child.stdout.setEncoding('utf8').on('data', (d: string) => { for (const m of d.matchAll(/^started (\d+)/gm)) started.push(m[1]!); });
  let timedOut = false;
  const stop = () => endTree(child, started);
  const timer = setTimeout(() => { timedOut = true; stop(); }, limitMs);
  signal.addEventListener('abort', stop, { once: true });
  try {
    await new Promise<void>((resolve, reject) => { child.once('error', reject); child.once('close', () => resolve()); });
  } catch { /* It could not be started: there will be no PDF. */ } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', stop);
    await rm(join(dir, 'profile'), { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => undefined);
  }
  signal.throwIfAborted();
  const name = office.kind === 'powerpoint' ? 'PowerPoint' : 'LibreOffice';
  if (timedOut) throw new UserError(t('{program} took too long to open this file and was stopped.', { program: name }));
  const pdf = join(dir, 'slides.pdf');
  if (!existsSync(pdf)) throw new UserError(t('{program} could not open this file. It may be damaged or protected by a password.', { program: name }));
  return pdf;
}
