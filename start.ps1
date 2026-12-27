# Kleiner lokaler Webserver, nur auf diesem PC erreichbar. Braucht keine Installation.
param([int]$Port = 8123, [switch]$NoBrowser)
$root = [IO.Path]::GetFullPath($PSScriptRoot).TrimEnd('\') + '\'
$types = @{ '.html' = 'text/html; charset=utf-8'; '.js' = 'text/javascript; charset=utf-8'; '.mjs' = 'text/javascript; charset=utf-8'; '.css' = 'text/css; charset=utf-8'; '.png' = 'image/png'; '.vrm' = 'model/gltf-binary' }
$server = New-Object Net.HttpListener
$server.Prefixes.Add("http://localhost:$Port/")
try { $server.Start() } catch { Write-Host "Port $Port ist belegt. Laeuft die App schon?"; exit 1 }
Write-Host "Bootshaus laeuft: http://localhost:$Port/   (Fenster schliessen = beenden)"
if (-not $NoBrowser) { Start-Process "http://localhost:$Port/" }
while ($server.IsListening) {
  $ctx = $server.GetContext()
  try {
    $path = [Uri]::UnescapeDataString($ctx.Request.Url.AbsolutePath).TrimStart('/')
    if (-not $path) { $path = 'index.html' }
    $file = [IO.Path]::GetFullPath((Join-Path $root $path))
    $type = $types[[IO.Path]::GetExtension($file)]
    if ($type -and $file.StartsWith($root) -and (Test-Path -LiteralPath $file -PathType Leaf)) {
      $bytes = [IO.File]::ReadAllBytes($file)
      $ctx.Response.ContentType = $type
      $ctx.Response.Headers.Add('Cache-Control', 'no-cache')
      $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
    } else { $ctx.Response.StatusCode = 404 }
  } catch { Write-Host $_ } finally { try { $ctx.Response.Close() } catch {} }
}
