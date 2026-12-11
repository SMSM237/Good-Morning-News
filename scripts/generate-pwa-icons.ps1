param([int[]]$Sizes = @(192, 512))

$ErrorActionPreference = "Stop"
Add-Type -AssemblyName System.Drawing

$iconDirectory = Join-Path $PSScriptRoot "..\public\icons"
foreach ($size in $Sizes) {
  $bitmap = [Drawing.Bitmap]::new($size, $size)
  $graphics = [Drawing.Graphics]::FromImage($bitmap)
  try {
    $graphics.SmoothingMode = [Drawing.Drawing2D.SmoothingMode]::AntiAlias
    $graphics.Clear([Drawing.ColorTranslator]::FromHtml("#050505"))
    $paper = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml("#f5f5f2"))
    $ink = [Drawing.SolidBrush]::new([Drawing.ColorTranslator]::FromHtml("#050505"))
    try {
      $marginX = [int]($size * 0.15625)
      $marginY = [int]($size * 0.125)
      $graphics.FillRectangle($paper, $marginX, $marginY, $size - (2 * $marginX), $size - (2 * $marginY))

      $fFont = [Drawing.Font]::new("Arial", $size * 0.56, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
      $archiveFont = [Drawing.Font]::new("Arial", $size * 0.055, [Drawing.FontStyle]::Bold, [Drawing.GraphicsUnit]::Pixel)
      try {
        $centered = [Drawing.StringFormat]::new()
        $centered.Alignment = [Drawing.StringAlignment]::Center
        $centered.LineAlignment = [Drawing.StringAlignment]::Center
        $graphics.DrawString("F", $fFont, $ink, [Drawing.RectangleF]::new(0, $size * 0.08, $size, $size * 0.67), $centered)
        $graphics.DrawString("ARCHIVE", $archiveFont, $ink, [Drawing.RectangleF]::new(0, $size * 0.72, $size, $size * 0.1), $centered)
      } finally {
        $fFont.Dispose()
        $archiveFont.Dispose()
      }
    } finally {
      $paper.Dispose()
      $ink.Dispose()
    }
    $output = Join-Path $iconDirectory "app-icon-$size.png"
    $bitmap.Save($output, [Drawing.Imaging.ImageFormat]::Png)
  } finally {
    $graphics.Dispose()
    $bitmap.Dispose()
  }
}
