$ErrorActionPreference = 'Stop'
$Root = Split-Path -Parent $MyInvocation.MyCommand.Path
$Port = 8080
$Listener = New-Object System.Net.HttpListener
$Listener.Prefixes.Add("http://localhost:$Port/")
$Listener.Start()

$Mime = @{
    '.html'        = 'text/html; charset=utf-8'
    '.js'          = 'application/javascript; charset=utf-8'
    '.css'         = 'text/css; charset=utf-8'
    '.svg'         = 'image/svg+xml'
    '.webmanifest' = 'application/manifest+json; charset=utf-8'
    '.json'        = 'application/json; charset=utf-8'
}

Write-Host "Servidor Emaus activo en http://localhost:$Port/ (Presiona Ctrl+C para cerrar)"
Start-Process "http://localhost:$Port/"

try {
    while ($Listener.IsListening) {
        $ctx = $Listener.GetContext()
        $reqPath = $ctx.Request.Url.AbsolutePath.TrimStart('/')
        if ($reqPath -eq '') { $reqPath = 'index.html' }
        $fullPath = Join-Path $Root $reqPath
        if (Test-Path $fullPath -PathType Leaf) {
            $ext = [System.IO.Path]::GetExtension($fullPath).ToLower()
            $ctx.Response.ContentType = if ($Mime.ContainsKey($ext)) { $Mime[$ext] } else { 'application/octet-stream' }
            $bytes = [System.IO.File]::ReadAllBytes($fullPath)
            $ctx.Response.ContentLength64 = $bytes.Length
            $ctx.Response.OutputStream.Write($bytes, 0, $bytes.Length)
        } else {
            $ctx.Response.StatusCode = 404
        }
        $ctx.Response.Close()
    }
} finally {
    $Listener.Stop()
}
