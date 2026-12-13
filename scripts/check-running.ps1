# Returns 200 when ProductPilot AI is already answering on this machine, otherwise 0.
try {
  $response = Invoke-WebRequest -UseBasicParsing -Uri 'http://127.0.0.1:3000/api/health' -TimeoutSec 2
  if ($response.StatusCode -eq 200) { Write-Output '200' } else { Write-Output '0' }
} catch {
  Write-Output '0'
}
