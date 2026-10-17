[CmdletBinding()]
param(
    [ValidateSet('bootstrap','certificate','tls')][string]$Phase = 'bootstrap',
    [string]$IdentityFile = 'C:\Users\WINDOWS\Downloads\mi\muskKey.pem',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$target = 'root@119.8.120.179'
$knownHosts = Join-Path $PSScriptRoot 'known_hosts'
Write-Output "目标：$target，新候选域名 api.muskswap.ai；阶段：$Phase。"
Write-Output '仅配置 Nginx/证书，不部署报价代码、数据库或链上合约。'
if (-not $Apply) { Write-Output '当前仅预览。加 -Apply 执行已获授权的服务器操作。'; return }
foreach ($path in @($IdentityFile,$knownHosts)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw '缺少 SSH 密钥或主机指纹文件。' }
}
$sshOptions = @('-F','NUL','-i',$IdentityFile,'-o','IdentitiesOnly=yes','-o','IdentityAgent=none',
    '-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o',"UserKnownHostsFile=$knownHosts",'-o','ConnectTimeout=10')
if ($Phase -eq 'certificate') {
    & ssh @sshOptions -p 22 $target 'certbot certonly --webroot -w /var/lib/letsencrypt --cert-name api.muskswap.ai -d api.muskswap.ai --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring'
    if ($LASTEXITCODE -ne 0) { throw '证书申请失败；未启用 TLS 配置。' }
    return
}
$files = @('edge-bootstrap.conf','edge-https.conf','edge-maps.conf','prepare-edge.sh','renew-hook.sh','cors.conf','request-filter.conf')
$paths = @($files | ForEach-Object {
    if ($_ -in @('cors.conf','request-filter.conf')) { Join-Path $PSScriptRoot "../../proxy/$_" }
    else { Join-Path $PSScriptRoot $_ }
})
foreach ($path in $paths) { if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "缺少配置文件：$path" } }
$stage = '/root/muskswap-candidate-edge-' + [guid]::NewGuid().ToString('N')
& ssh @sshOptions -p 22 $target "install -d -m 700 '$stage'"
if ($LASTEXITCODE -ne 0) { throw '创建上传目录失败。' }
& scp @sshOptions -P 22 @paths "${target}:$stage/"
if ($LASTEXITCODE -ne 0) { throw '配置上传失败；未切换服务。' }
& ssh @sshOptions -p 22 $target "sed -i 's/\r$//' '$stage/prepare-edge.sh' '$stage/renew-hook.sh' && bash '$stage/prepare-edge.sh' '$Phase' '$stage'"
if ($LASTEXITCODE -ne 0) { throw '服务器配置失败；保留上传目录供排查。' }
$uploaded = ($files | ForEach-Object { "'$stage/$_'" }) -join ' '
& ssh @sshOptions -p 22 $target "rm -f -- $uploaded && rmdir -- '$stage'"
if ($LASTEXITCODE -ne 0) { Write-Warning '配置已应用；本次上传临时目录未清理。' }
