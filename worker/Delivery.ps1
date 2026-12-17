param([switch]$Once)
$ErrorActionPreference='Stop'
$dir=Join-Path $env:LOCALAPPDATA 'ArchiveVault'
$c=Import-Clixml (Join-Path $dir 'delivery.xml')
$lock=[Threading.Mutex]::new($false,'Local\ArchiveVaultDelivery')
try {
 try {$owner=$lock.WaitOne(0)} catch [Threading.AbandonedMutexException] {$owner=$true}
 if(!$owner){throw 'Already running'}
 $config=@{folder=$c.folder;url=$c.url;secret=[Net.NetworkCredential]::new('',$c.secret).Password}
 $python=Join-Path $env:LOCALAPPDATA 'Programs\Python\Python313\python.exe'
 $options=@('-I','-B',(Join-Path $PSScriptRoot 'delivery.py'))
 if($Once){$options+='--once'}
 $config | ConvertTo-Json -Compress | & $python @options
 if($LASTEXITCODE){throw 'Delivery failed. Check delivery.log.'}
} finally {$lock.Dispose()}