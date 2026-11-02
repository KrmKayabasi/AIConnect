param([Parameter(Mandatory=$true)][string]$ScenePath, [Parameter(Mandatory=$true)][string]$OutputPath)
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Drawing
$scene = Get-Content -LiteralPath $ScenePath -Raw -Encoding UTF8 | ConvertFrom-Json
$bitmap = New-Object System.Drawing.Bitmap($scene.width, $scene.height)
$graphics = [System.Drawing.Graphics]::FromImage($bitmap)
$graphics.Clear([System.Drawing.Color]::White)
$graphics.SmoothingMode = 'AntiAlias'
$graphics.TextRenderingHint = 'AntiAliasGridFit'
function Rounded-Path($x, $y, $w, $h) {
    $path = New-Object System.Drawing.Drawing2D.GraphicsPath
    $d = [single][Math]::Min(16, [Math]::Min($w, $h) / 2)
    $path.AddArc([single]$x, [single]$y, $d, $d, 180, 90)
    $path.AddArc([single]($x+$w-$d), [single]$y, $d, $d, 270, 90)
    $path.AddArc([single]($x+$w-$d), [single]($y+$h-$d), $d, $d, 0, 90)
    $path.AddArc([single]$x, [single]($y+$h-$d), $d, $d, 90, 90)
    $path.CloseFigure()
    return $path
}
try {
    foreach ($e in $scene.elements) {
        $pen = New-Object System.Drawing.Pen([System.Drawing.ColorTranslator]::FromHtml($e.strokeColor), $e.strokeWidth)
        $brush = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($e.strokeColor))
        try {
            if ($e.type -eq 'text') {
                $font = New-Object System.Drawing.Font('Arial', $e.fontSize, [System.Drawing.FontStyle]::Regular, [System.Drawing.GraphicsUnit]::Pixel)
                $format = [System.Drawing.StringFormat]::GenericTypographic.Clone()
                $format.FormatFlags = $format.FormatFlags -bor [System.Drawing.StringFormatFlags]::MeasureTrailingSpaces
                foreach ($line in ($e.text -split "`n")) {
                    $size = $graphics.MeasureString($line, $font, 10000, $format)
                    if ($size.Width -gt ($e.width + 1)) { throw "Text overflow in $($e.id): $line ($($size.Width) > $($e.width))" }
                }
                if ($e.textAlign -eq 'center') { $format.Alignment = 'Center' }
                if ($e.textAlign -eq 'right') { $format.Alignment = 'Far' }
                $rect = New-Object System.Drawing.RectangleF([single]$e.x, [single]$e.y, [single]$e.width, [single]($e.height+4))
                $graphics.DrawString($e.text, $font, $brush, $rect, $format)
                $format.Dispose()
                $font.Dispose()
            } elseif ($e.type -eq 'rectangle' -or $e.type -eq 'ellipse') {
                $path = $null
                if ($e.type -eq 'rectangle' -and $null -ne $e.roundness) { $path = Rounded-Path $e.x $e.y $e.width $e.height }
                if ($e.backgroundColor -ne 'transparent') {
                    $fill = New-Object System.Drawing.SolidBrush([System.Drawing.ColorTranslator]::FromHtml($e.backgroundColor))
                    if ($e.type -eq 'ellipse') { $graphics.FillEllipse($fill, $e.x, $e.y, $e.width, $e.height) }
                    elseif ($path) { $graphics.FillPath($fill, $path) }
                    else { $graphics.FillRectangle($fill, $e.x, $e.y, $e.width, $e.height) }
                    $fill.Dispose()
                }
                if ($e.type -eq 'ellipse') { $graphics.DrawEllipse($pen, $e.x, $e.y, $e.width, $e.height) }
                elseif ($path) { $graphics.DrawPath($pen, $path); $path.Dispose() }
                else { $graphics.DrawRectangle($pen, $e.x, $e.y, $e.width, $e.height) }
            } elseif ($e.type -eq 'line' -or $e.type -eq 'arrow') {
                if ($e.type -eq 'arrow') { $pen.CustomEndCap = New-Object System.Drawing.Drawing2D.AdjustableArrowCap(5, 6) }
                $graphics.DrawLine($pen, [single]$e.x, [single]$e.y, [single]($e.x + $e.points[1][0]), [single]($e.y + $e.points[1][1]))
            }
        } finally { $pen.Dispose(); $brush.Dispose() }
    }
    $stream = [System.IO.File]::Open($OutputPath, [System.IO.FileMode]::Create, [System.IO.FileAccess]::Write)
    try { $bitmap.Save($stream, [System.Drawing.Imaging.ImageFormat]::Png) }
    finally { $stream.Dispose() }
} finally { $graphics.Dispose(); $bitmap.Dispose() }
