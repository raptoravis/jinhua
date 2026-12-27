[CmdletBinding()]
param([switch]$Bootstrap,[switch]$FirstCertificate)
$ErrorActionPreference='Stop'
$PSNativeCommandUseErrorActionPreference=$true
Set-Location -LiteralPath (Resolve-Path (Join-Path $PSScriptRoot '../..'))
$key=Join-Path $env:USERPROFILE '.ssh/chaying_deploy'
$known=Join-Path $env:USERPROFILE '.ssh/chaying_known_hosts'
$opts=@('-i',$key,'-o','IdentitiesOnly=yes','-o','StrictHostKeyChecking=yes','-o',"UserKnownHostsFile=$known",'-o','BatchMode=yes','-o','ConnectTimeout=15')
$server='root@8.153.191.157'
function Invoke-JinhuaReleaseScript([string]$script,[string]$arg=''){
  Get-Content -LiteralPath "$PSScriptRoot/$script" -Encoding utf8 -Raw | ssh.exe -T @opts $server "tr -d '\r' | bash -s -- $arg"
  if($LASTEXITCODE){throw "远程步骤 $script 失败。"}
}
if($Bootstrap){Invoke-JinhuaReleaseScript 'bootstrap.sh'}
if($FirstCertificate){Invoke-JinhuaReleaseScript 'acme.sh';Invoke-JinhuaReleaseScript 'issue.sh'}
$release=(Get-Date -Format 'yyyyMMddHHmmss')+'-'+[guid]::NewGuid().ToString('N').Substring(0,8)
$archive=".m0/jinhua-$release.tar.gz"
New-Item -ItemType Directory -Force -Path '.m0' | Out-Null
$files=@('package.json','deploy/ecs/jinhua.service','deploy/ecs/nginx.conf','deploy/ecs/jinhua-backup.service','deploy/ecs/jinhua-backup.timer','deploy/ecs/backup.py')
$files+=@('packages/shared/src/civilization/academy-data.json','packages/shared/src/civilization/academy-LICENSE.txt')
$files+=@('packages/ha/control.ts','packages/ha/peer.ts','packages/ha/maintain.ts')
$files+=Get-ChildItem 'packages/realm' -File -Filter '*.ts'|ForEach-Object {'packages/realm/'+$_.Name}
$files+=Get-ChildItem 'packages/shared/src' -Recurse -File -Filter '*.ts'|ForEach-Object {[IO.Path]::GetRelativePath($PWD.Path,$_.FullName).Replace('\','/')}
$files+=@('packages/realm/client/index.html','packages/realm/client/play.js','packages/realm/client/style.css','packages/realm/client/atlas.png')
$files+=@('packages/realm/client/council.js','packages/realm/client/council.css','node_modules/ws/package.json','node_modules/ws/LICENSE','node_modules/ws/index.js','node_modules/ws/wrapper.mjs')
$files+=Get-ChildItem 'node_modules/ws/lib' -File -Filter '*.js'|ForEach-Object {'node_modules/ws/lib/'+$_.Name}
tar.exe -czf $archive @files
if($LASTEXITCODE){throw '打包失败。'}
scp.exe -q @opts $archive "$($server):/tmp/jinhua-$release.tar.gz"
if($LASTEXITCODE){throw '上传失败。'}
Invoke-JinhuaReleaseScript 'release.sh' $release
