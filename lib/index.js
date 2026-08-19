// @local/dsh-ctl host half.
//
// Provides same-origin JSON endpoints used by the browser half:
//   POST /api/dsh-ctl/restart     - restart the dsh web process
//   POST /api/dsh-ctl/shutdown    - shutdown the dsh web process
//   POST /api/dsh-ctl/add-treats  - top up the whale-girl pet's 小鱼干 (treats)
//
// The restart/shutdown logic is fully self-contained (a detached PowerShell
// helper survives the dsh process it kills), and the treats top-up reaches the
// pet's own runtime ledger without editing the pet package on disk, so this
// package keeps working across pet package updates.
import { spawn } from 'node:child_process'

export const name = 'dsh-ctl'
export const inject = ['webServer']

function json(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' })
  res.end(JSON.stringify(body))
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    let size = 0
    const chunks = []
    req.on('data', (chunk) => {
      size += chunk.length
      if (size > 64 * 1024) {
        reject(new Error('body-too-large'))
        req.destroy()
        return
      }
      chunks.push(chunk)
    })
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({})
        return
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')))
      } catch {
        reject(new Error('invalid-json'))
      }
    })
    req.on('error', reject)
  })
}

function postRoute(path, run) {
  return {
    kind: 'exact',
    path,
    handler: (req, res) => {
      if (req.method !== 'POST') {
        json(res, 405, { ok: false, error: 'method-not-allowed' })
        return
      }
      readJsonBody(req).then((body) => {
        const record = (typeof body === 'object' && body !== null) ? body : {}
        return run(record).then(
          (value) => json(res, 200, value),
          (error) => json(res, 400, { ok: false, error: String(error && error.message || error) }),
        )
      }, (error) => {
        json(res, 400, { ok: false, error: String(error && error.message || error) })
      })
    },
  }
}

// The detached helper: waits 1s (so the HTTP response flushes), locates the dsh
// node process by command line (or port 3080 fallback), kills it, and for
// restart relaunches the exact captured command line.
const HELPER = [
  "param([string]$Mode = 'restart')",
  "$ErrorActionPreference = 'SilentlyContinue'",
  "Start-Sleep -Seconds 1",
  "$proc = $null",
  "try {",
  "  $proc = @(Get-CimInstance Win32_Process -Filter \"Name='node.exe'\" | Where-Object { $_.CommandLine -match 'deepseek-ai' -and $_.CommandLine -match 'bin\\.js' })[0]",
  "} catch {}",
  "if (-not $proc) {",
  "  try {",
  "    $c = @(Get-NetTCPConnection -LocalPort 3080 -State Listen -ErrorAction SilentlyContinue)[0]",
  "    if ($c) { $proc = Get-CimInstance Win32_Process -Filter \"ProcessId=$($c.OwningProcess)\" }",
  "  } catch {}",
  "}",
  "if (-not $proc) {",
  "  Set-Content -LiteralPath (Join-Path $env:TEMP 'dsh-ctl.log') -Value 'DSH process not found'",
  "  exit 1",
  "}",
  "$targetPid = [int]$proc.ProcessId",
  "$cmdLine = [string]$proc.CommandLine",
  "Set-Content -LiteralPath (Join-Path $env:TEMP 'dsh-ctl.log') -Value (\"target=$targetPid mode=$Mode\")",
  "taskkill /PID $targetPid /T /F | Out-Null",
  "if ($Mode -eq 'restart') {",
  "  Start-Sleep -Milliseconds 800",
  "  $m = [regex]::Match($cmdLine, '^\"([^\"]+)\"(.*)$')",
  "  if ($m.Success) {",
  "    $exe = $m.Groups[1].Value",
  "    $rest = ($m.Groups[2].Value).Trim()",
  "    Start-Process -FilePath $exe -ArgumentList $rest -WindowStyle Hidden",
  "  }",
  "}",
].join('\n')

// A small launcher command that writes the helper to %TEMP% and Start-Process's
// it fully detached (so it survives the dsh process being killed).
function launch(mode) {
  return [
    "$helper = @'",
    HELPER,
    "'@",
    "$h = Join-Path $env:TEMP 'dsh-ctl.ps1'",
    "Set-Content -LiteralPath $h -Value $helper -Encoding UTF8",
    "Start-Process -FilePath 'powershell.exe' -ArgumentList @('-NoProfile','-ExecutionPolicy','Bypass','-File',$h,'-Mode','" + mode + "') -WindowStyle Hidden",
    "Write-Output 'launched'",
  ].join('\n')
}

function runControl(mode) {
  return new Promise((resolve) => {
    let settled = false
    const finish = (ok) => {
      if (settled) return
      settled = true
      resolve({ ok })
    }
    try {
      const child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', launch(mode)], {
        stdio: 'ignore',
        windowsHide: true,
      })
      child.on('error', () => finish(false))
      child.on('exit', (code) => finish(code === 0))
    } catch {
      finish(false)
    }
  })
}

// Runtime-augment the pet service with an addTreats method that writes into the
// pet's own treat ledger and flushes it. This keeps the feature working across
// pet package updates because it never edits the pet package on disk.
function ensurePetTreats(pet) {
  if (!pet) return false
  if (typeof pet.addTreats === 'function') return true
  const proto = pet.constructor && pet.constructor.prototype
  if (!proto) return false
  proto.addTreats = async function addTreats(count) {
    const n = Math.floor(Number(count))
    if (!Number.isFinite(n) || n < 0 || n > 100000) return { ok: false, error: 'invalid-count' }
    const ledger = this.ledger
    if (!ledger || !ledger.snapshot || !ledger.snapshot.treats) return { ok: false, error: 'ledger-unavailable' }
    const max = (ledger.treatConfig && ledger.treatConfig.maxTreats) || 20
    const current = ledger.snapshot.treats.treats || 0
    const next = Math.min(max, Math.max(0, current + n))
    if (next !== current) {
      ledger.current = { ...ledger.current, treats: { ...ledger.current.treats, treats: next } }
      ledger.dirty = true
      if (typeof this.flush === 'function') this.flush()
    }
    return { ok: true, stocked: next, max }
  }
  return true
}

export function apply(ctx) {
  const register = ctx.webServer && ctx.webServer.register.bind(ctx.webServer)
  if (!register) return

  register(postRoute('/api/dsh-ctl/restart', () => runControl('restart')))
  register(postRoute('/api/dsh-ctl/shutdown', () => runControl('shutdown')))
  register(postRoute('/api/dsh-ctl/add-treats', (body) => {
    const pet = ctx.get('pet')
    if (!pet) return Promise.reject(new Error('pet-unavailable'))
    if (!ensurePetTreats(pet)) return Promise.reject(new Error('cannot-augment-pet'))
    const count = body.count
    if (typeof count !== 'number' || !Number.isFinite(count)) return Promise.reject(new Error('invalid-count'))
    return pet.addTreats(count)
  }))
}
