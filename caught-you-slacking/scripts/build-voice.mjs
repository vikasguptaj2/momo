import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { mkdirSync } from 'node:fs';

if (process.platform === 'win32') {
  const framework = join(process.env.SystemRoot, 'Microsoft.NET');
  const compiler = join(framework, 'Framework64', 'v4.0.30319', 'csc.exe');
  const speech = join(framework, 'assembly', 'GAC_MSIL', 'System.Speech', 'v4.0_4.0.0.0__31bf3856ad364e35', 'System.Speech.dll');
  mkdirSync('resources/windows-monitor', { recursive: true });
  const result = spawnSync(compiler, ['/nologo', '/optimize+', '/target:exe', '/out:' + join('resources', 'windows-monitor', 'ScoutVoice.exe'),
    '/reference:' + speech, join('native-speech', 'ScoutVoice.cs')], { stdio: 'inherit', windowsHide: true });
  if (result.status !== 0) throw new Error('Install the Windows .NET Framework 4.8 speech components to build Scout voice.');
}
