[CmdletBinding()]
param(
    [ValidateSet('bootstrap','certificate','tls')][string]$Phase = 'bootstrap',
    [ValidateSet('candidate','fafafa')][string]$Site = 'candidate',
    [string]$IdentityFile = 'C:\Users\WINDOWS\Downloads\mi\muskKey.pem',
    [switch]$Apply
)
$ErrorActionPreference = 'Stop'
$target = 'root@119.8.120.179'
$knownHosts = Join-Path $PSScriptRoot 'known_hosts'
$domain = if ($Site -eq 'fafafa') { 'fafafa.muskswap.ai' } else { 'api.muskswap.ai' }
Write-Output "目标：$target，域名 $domain；阶段：$Phase。"
Write-Output '仅配置 Nginx/证书，不部署报价代码、数据库或链上合约。'
if (-not $Apply) { Write-Output '当前仅预览。加 -Apply 执行已获授权的服务器操作。'; return }
foreach ($path in @($IdentityFile,$knownHosts)) {
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw '缺少 SSH 密钥或主机指纹文件。' }
}
$sshOptions = @('-F','NUL','-i',$IdentityFile,'-o','IdentitiesOnly=yes','-o','IdentityAgent=none',
    '-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o',"UserKnownHostsFile=$knownHosts",'-o','ConnectTimeout=10')
if ($Phase -eq 'certificate') {
    & ssh @sshOptions -p 22 $target "certbot certonly --webroot -w /var/lib/letsencrypt --cert-name $domain -d $domain --non-interactive --agree-tos --register-unsafely-without-email --keep-until-expiring"
    if ($LASTEXITCODE -ne 0) { throw '证书申请失败；未启用 TLS 配置。' }
    return
}
$files = if ($Site -eq 'fafafa') {
    @('fafafa-bootstrap.conf','fafafa-https.conf','prepare-edge.sh','renew-hook.sh')
} else {
    @('edge-bootstrap.conf','edge-https.conf','edge-maps.conf','prepare-edge.sh','renew-hook.sh','candidate-cors.conf','candidate-request-filter.conf','candidate-real-ip.conf')
}
$paths = @($files | ForEach-Object {
    Join-Path $PSScriptRoot $_
})
foreach ($path in $paths) { if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "缺少配置文件：$path" } }
$stage = '/root/muskswap-candidate-edge-' + [guid]::NewGuid().ToString('N')
& ssh @sshOptions -p 22 $target "install -d -m 700 '$stage'"
if ($LASTEXITCODE -ne 0) { throw '创建上传目录失败。' }
& scp @sshOptions -P 22 @paths "${target}:$stage/"
if ($LASTEXITCODE -ne 0) { throw '配置上传失败；未切换服务。' }
& ssh @sshOptions -p 22 $target "sed -i 's/\r$//' '$stage/prepare-edge.sh' '$stage/renew-hook.sh' && bash -n '$stage/prepare-edge.sh' && bash '$stage/prepare-edge.sh' '$Phase' '$stage' '$Site'"
if ($LASTEXITCODE -ne 0) { throw '服务器配置失败；保留上传目录供排查。' }
$uploaded = ($files | ForEach-Object { "'$stage/$_'" }) -join ' '
& ssh @sshOptions -p 22 $target "rm -f -- $uploaded && rmdir -- '$stage'"
if ($LASTEXITCODE -ne 0) { Write-Warning '配置已应用；本次上传临时目录未清理。' }
