[CmdletBinding()]
param(
    [string]$IdentityFile = 'C:\Users\WINDOWS\Downloads\mi\BTAWS (2).pem',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$configDir = Join-Path $PSScriptRoot '../proxy'
$files = @('nginx.conf', 'cors.conf', 'subgraphs.conf', 'request-filter.conf', 'market-maps.conf', 'market-locations.conf', 'muskswap-proxy.service', 'muskswap-transit.service',
    'logrotate.conf', 'server.mjs', 'pools.mjs', 'transport.mjs', 'quote3.mjs', 'candidates.mjs', 'cache.mjs', 'query.mjs', 'errors.mjs', 'key-config.mjs', 'key-pool.mjs', 'relay.mjs', 'install.sh')
$knownHosts = Join-Path $configDir 'known_hosts'
$paths = @($files | ForEach-Object {
    if ($_ -eq 'install.sh') { Join-Path $PSScriptRoot $_ }
    elseif ($_ -in @('server.mjs', 'pools.mjs', 'transport.mjs', 'quote3.mjs')) { Join-Path $PSScriptRoot "../transit/$_" }
    elseif ($_ -eq 'candidates.mjs') { Join-Path $PSScriptRoot '../pancake/candidates.mjs' }
    elseif ($_ -eq 'cache.mjs') { Join-Path $PSScriptRoot '../shared/cache.mjs' }
    elseif ($_ -eq 'relay.mjs') { Join-Path $PSScriptRoot '../market/relay.mjs' }
    elseif ($_ -in @('query.mjs', 'errors.mjs', 'key-config.mjs', 'key-pool.mjs')) { Join-Path $PSScriptRoot "../graph/$_" }
    else { Join-Path $configDir $_ }
})
foreach ($file in $paths + @($knownHosts)) {
    if (-not (Test-Path -LiteralPath $file -PathType Leaf)) { throw "缺少文件：$file" }
}
Write-Output '目标：ubuntu@43.199.41.100:22，Nginx 使用 18064，服务器目录 /opt/muskswap-backend。'
Write-Output 'Transit 解析服务仅用本机 Unix socket；需要独立 Node 22+：/opt/muskswap-runtime/node/bin/node。'
Write-Output ('上传文件：' + ($files -join ', '))
Write-Output '凭据独立维护；首次启用多 Key 前需单独同步 backend/.env，不会随代码上传。'
if (-not $Apply) {
    Write-Output '当前仅预览，无网络请求；确认部署并完成首次切换准备后，使用 -Apply 部署。'
    return
}
if (-not (Test-Path -LiteralPath $IdentityFile -PathType Leaf)) { throw 'SSH 密钥文件不存在。' }
# 仅把文件路径交给 SSH/SCP；不读取密钥内容。
$sshOptions = @('-F', 'NUL', '-i', $IdentityFile, '-o', 'IdentitiesOnly=yes', '-o', 'IdentityAgent=none',
    '-o', 'BatchMode=yes', '-o', 'StrictHostKeyChecking=yes', '-o', "UserKnownHostsFile=$knownHosts", '-o', 'ConnectTimeout=10')
$target = 'ubuntu@43.199.41.100'
$stage = '/home/ubuntu/muskswap-proxy-upload-' + [guid]::NewGuid().ToString('N')
& ssh @sshOptions -p 22 $target "mkdir -m 700 '$stage'"
if ($LASTEXITCODE -ne 0) { throw '服务器上传目录创建失败。' }
& scp @sshOptions -P 22 @paths "${target}:$stage/"
if ($LASTEXITCODE -ne 0) { throw '文件上传失败；未切换服务。' }
& ssh @sshOptions -p 22 $target "sudo -n bash '$stage/install.sh' '$stage'"
if ($LASTEXITCODE -ne 0) { throw '服务器校验或切换失败；请按输出检查，上传文件保留用于排查。' }
# 固定清单，只清理本次上传的文件；不递归删除服务器目录。
$quotedFiles = ($files | ForEach-Object { "'$stage/$_'" }) -join ' '
& ssh @sshOptions -p 22 $target "rm -f -- $quotedFiles && rmdir -- '$stage'"
if ($LASTEXITCODE -ne 0) { Write-Warning '代理已切换，本次上传临时目录未清理。' }
