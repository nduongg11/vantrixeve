$ErrorActionPreference = 'Stop'
$indexPath = Join-Path $PSScriptRoot 'index.html'
if (-not (Test-Path -LiteralPath $indexPath)) {
  throw "Không tìm thấy index.html trong $PSScriptRoot. Hãy chạy script tại thư mục mã nguồn đầy đủ vantrixeve-main."
}
$content = Get-Content -LiteralPath $indexPath -Raw -Encoding UTF8
$before = $content
$content = [regex]::Replace(
  $content,
  '(<script\s+src="/assets/js/peakzone-dupr-display\.js\?v=)[^"]+("\s*>\s*</script>)',
  '${1}20261228-thuyduong-verified-01${2}',
  [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
)
$content = [regex]::Replace(
  $content,
  '(<script\s+src="/assets/js/22-peakzone-lobby\.js\?v=)[^"]+("\s*>\s*</script>)',
  '${1}20261228-lounge-owner-kick-verified-thuyduong-01${2}',
  [System.Text.RegularExpressions.RegexOptions]::IgnoreCase
)
if ($content -eq $before) {
  if ($content -notmatch 'peakzone-dupr-display\.js\?v=20261228-thuyduong-verified-01' -or $content -notmatch '22-peakzone-lobby\.js\?v=20261228-lounge-owner-kick-verified-thuyduong-01') {
    throw 'Không tìm thấy một hoặc cả hai thẻ script cần cập nhật. Không thay đổi index.html.'
  }
}
$utf8NoBom = New-Object System.Text.UTF8Encoding($false)
[System.IO.File]::WriteAllText($indexPath, $content, $utf8NoBom)
Write-Host 'Đã cập nhật cache version cho DUPr display và Sảnh Trà Đá.' -ForegroundColor Green
