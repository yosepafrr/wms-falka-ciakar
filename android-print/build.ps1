$ErrorActionPreference = 'Stop'
$root = Join-Path $PSScriptRoot '..\node_modules\.android-tools'
$env:JAVA_HOME = (Get-Item "$root\jdk\jdk-*").FullName
$java = "$env:JAVA_HOME\bin"
$tools = "$root\tools\android-15"
$platform = "$root\platform\android-35\android.jar"
$out = (New-Item -ItemType Directory -Force "$root\build").FullName
$key = "$root\debug.keystore"
function Run($program, [string[]]$arguments) {
    & $program @arguments
    if ($LASTEXITCODE -ne 0) { throw "Gagal menjalankan $program" }
}
Push-Location $PSScriptRoot
try {
    Run "$java\javac.exe" @('-encoding','UTF-8','--release','8','-cp',$platform,'-d',$out,'MainActivity.java','PreviewGrid.java','PrintTransfer.java','Label.java','LabelTest.java')
    Run "$java\java.exe" @('-cp',$out,'id.falka.print.LabelTest')
    Run "$tools\d8.bat" (@('--min-api','26','--lib',$platform,'--output',$out) + (Get-ChildItem "$out\id\falka\print\*.class" -Exclude 'LabelTest.class').FullName)
    Run "$tools\aapt2.exe" @('link','-I',$platform,'--manifest','AndroidManifest.xml','-o',"$out\unsigned.apk")
    Run "$java\jar.exe" @('uf',"$out\unsigned.apk",'-C',$out,'classes.dex')
    Run "$tools\zipalign.exe" @('-f','4',"$out\unsigned.apk","$out\aligned.apk")
    if (!(Test-Path $key)) {
        Run "$java\keytool.exe" @('-genkeypair','-keystore',$key,'-alias','androiddebugkey','-storepass','android','-keypass','android','-dname','CN=Android Debug','-keyalg','RSA','-validity','3650')
    }
    $apk = "$out\Cetak-Falka.apk"
    Run "$tools\apksigner.bat" @('sign','--ks',$key,'--ks-pass','pass:android','--out',$apk,"$out\aligned.apk")
    Run "$tools\apksigner.bat" @('verify','--verbose',$apk)
    Run "$tools\aapt.exe" @('dump','badging',$apk)
} finally {
    Pop-Location
}