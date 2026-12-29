#requires -Version 5.1
[CmdletBinding()]
param(
    [string]$PgBin = $env:AYDA_PG_BIN,
    [switch]$StaticOnly,
    [switch]$RemoveArtifacts
)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'
$repo = Split-Path -Parent $PSScriptRoot
$scripts = Join-Path $repo 'database\scripts'
$bootstrap = @(
    @('postgres', '01_create_database.sql'),
    @('ask_your_database', '02_create_schema.sql'),
    @('ask_your_database', '03_create_tables.sql'),
    @('ask_your_database', '04_create_indexes.sql'),
    @('ask_your_database', '05_create_constraints.sql'),
    @('ask_your_database', '06_seed_data.sql'),
    @('ask_your_database', '07_create_readonly_role.sql'),
    @('postgres', '08_create_application_database.sql'),
    @('ask_your_database_agent', '09_create_application_schema.sql')
)
$testFiles = @('database_foundation.sql','database_verification_guard.sql','database_test_helpers.sql','database_target_tests.sql','database_application_tests.sql','database_login_permissions.sql')
$tokens = $null
$parseErrors = $null
$null = [System.Management.Automation.Language.Parser]::ParseFile($PSCommandPath, [ref]$tokens, [ref]$parseErrors)
if ($parseErrors.Count -gt 0) { throw ($parseErrors | Out-String) }
if (@(Get-ChildItem -LiteralPath $scripts -Filter '*.sql').Count -ne 9) { throw 'Expected exactly nine bootstrap SQL scripts; review the execution manifest.' }
foreach ($step in $bootstrap) {
    $path = Join-Path $scripts $step[1]
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing bootstrap: $path" }
    if ((Get-Content -LiteralPath $path -Raw) -notmatch '(?m)^\\set ON_ERROR_STOP (on|1)\s*$') { throw "Missing fail-fast psql setting: $path" }
}
foreach ($name in $testFiles) {
    if (-not (Test-Path -LiteralPath (Join-Path $PSScriptRoot $name) -PathType Leaf)) { throw "Missing SQL test: $name" }
}
$appSql = Get-Content -LiteralPath (Join-Path $scripts '09_create_application_schema.sql') -Raw
$targetSql = Get-Content -LiteralPath (Join-Path $scripts '03_create_tables.sql') -Raw
if ([regex]::Matches($appSql, 'CREATE TABLE IF NOT EXISTS application\.').Count -ne 10 -or
    [regex]::Matches($targetSql, 'CREATE TABLE IF NOT EXISTS app\.').Count -ne 8) { throw 'Entity declaration inventory changed; review verification assertions.' }
Write-Host 'Static checks completed: PowerShell parser, file manifest, fail-fast settings and entity declaration inventory.'
if ($StaticOnly) {
    Write-Host 'PostgreSQL SQL parsing, bootstrap, privilege tests and rerun tests: NOT RUN (-StaticOnly).'
    return
}
if ($env:OS -ne 'Windows_NT') { throw 'The disposable-cluster runner requires Windows (including its per-user directory ACL support).' }

if (-not $PgBin) {
    $psqlCommand = Get-Command psql.exe -ErrorAction SilentlyContinue
    if ($psqlCommand) { $PgBin = Split-Path -Parent $psqlCommand.Source }
}
if (-not $PgBin) { throw 'PostgreSQL unavailable. Set AYDA_PG_BIN or supply -PgBin with a PostgreSQL 16+ bin directory; use -StaticOnly for source checks.' }
$tools = @{}
foreach ($name in @('psql','initdb','pg_ctl','postgres')) {
    $path = Join-Path $PgBin "$name.exe"
    if (-not (Test-Path -LiteralPath $path -PathType Leaf)) { throw "Required PostgreSQL binary unavailable: $path" }
    $tools[$name] = (Resolve-Path -LiteralPath $path).Path
}
$majors = @()
foreach ($name in @('psql','initdb','pg_ctl','postgres')) {
    $version = & $tools[$name] --version
    if ($LASTEXITCODE -ne 0) { throw "Cannot identify $name version" }
    $match = [regex]::Match(($version -join ' '), '\(PostgreSQL\)\s+(\d+)')
    if (-not $match.Success) { throw "Unrecognized $name version: $version" }
    $majors += [int]$match.Groups[1].Value
    Write-Host ($version -join ' ')
}
if (@($majors | Select-Object -Unique).Count -ne 1 -or $majors[0] -lt 16) { throw 'Use matching PostgreSQL 16+ binaries from one installation.' }

$runId = [guid]::NewGuid().ToString('N')
$root = Join-Path ([IO.Path]::GetTempPath()) "ayda-pg-verification-$runId"
$data = (Join-Path $root 'data').Replace('\','/')
$marker = Join-Path $root 'verification-owner.txt'
$log = Join-Path $root 'verification.log'
$serverLog = Join-Path $root 'postgres.log'
$passwordFile = Join-Path $root 'initdb-password.txt'
$created = $false
$startAttempted = $false
$stopped = $true
$testsSucceeded = $false
$savedEnvironment = @{}
Get-ChildItem Env: | Where-Object { $_.Name -match '^PG' -or $_.Name -eq 'AYDA_VERIFICATION_PASSWORD' } | ForEach-Object { $savedEnvironment[$_.Name] = $_.Value }

function Invoke-Pg {
    param([string]$Tool, [string[]]$Arguments, [string]$InputText, [switch]$CaptureOnly)
    $previousPreference = $ErrorActionPreference
    $ErrorActionPreference = 'Continue'
    try {
        if ($PSBoundParameters.ContainsKey('InputText')) {
            $output = @($InputText | & $tools[$Tool] @Arguments 2>&1)
        } else {
            $output = @(& $tools[$Tool] @Arguments 2>&1)
        }
        $code = $LASTEXITCODE
    } finally { $ErrorActionPreference = $previousPreference }
    $lines = @($output | ForEach-Object { $_.ToString() })
    if (-not $CaptureOnly) {
        foreach ($line in $lines) { Write-Host $line }
        if ($lines.Count) { Add-Content -LiteralPath $log -Value $lines -Encoding UTF8 }
    }
    [pscustomobject]@{ ExitCode = $code; Output = ($lines -join "`n") }
}
function Invoke-Sql {
    param([string]$Database, [string]$File, [string]$Sql, [string]$User = 'ayda_verify_admin', [string[]]$Extra = @(), [switch]$CaptureOnly, [switch]$AllowFailure)
    $arguments = @('-X','--no-password','-h','127.0.0.1','-p',"$port",'-U',$User,'-d',$Database,'-v','ON_ERROR_STOP=1','-v',"verification_token=$runId",'-v',"verification_data_dir=$data") + $Extra
    if ($File) {
        $result = Invoke-Pg -Tool psql -Arguments ($arguments + @('-f',$File)) -CaptureOnly:$CaptureOnly
    } else {
        $result = Invoke-Pg -Tool psql -Arguments $arguments -InputText $Sql -CaptureOnly:$CaptureOnly
    }
    if (-not $AllowFailure -and $result.ExitCode -ne 0) { throw "psql failed for $Database (exit $($result.ExitCode)); see $log" }
    $result
}
function Get-DataSnapshot {
    param([string]$Database, [string]$Schema, [string[]]$Tables)
    $parts = foreach ($table in $Tables) {
        "SELECT '$table' AS name, coalesce(jsonb_agg(to_jsonb(t) ORDER BY to_jsonb(t)::text),'[]'::jsonb)::text AS value FROM $Schema.$table t"
    }
    $query = ($parts -join ' UNION ALL ') + ' ORDER BY name;'
    $rows = Invoke-Sql -Database $Database -Sql $query -Extra @('-qAt') -CaptureOnly
    $sequences = Invoke-Sql -Database $Database -Sql "SELECT sequencename,start_value,increment_by,last_value FROM pg_catalog.pg_sequences WHERE schemaname = '$Schema' ORDER BY sequencename;" -Extra @('-qAt') -CaptureOnly
    $rows.Output + "`nSEQUENCES`n" + $sequences.Output
}
function Invoke-Smoke {
    $null = Invoke-Sql -Database postgres -File (Join-Path $PSScriptRoot 'database_foundation.sql')
    $null = Invoke-Sql -Database ask_your_database -User ayda_verify_reader -File (Join-Path $PSScriptRoot 'database_login_permissions.sql') -Extra @('-v','expected_login=ayda_verify_reader','-v','test_reader=true')
    $null = Invoke-Sql -Database ask_your_database -User ayda_verify_writer -File (Join-Path $PSScriptRoot 'database_login_permissions.sql') -Extra @('-v','expected_login=ayda_verify_writer','-v','test_reader=false')
    $denied = Invoke-Sql -Database ask_your_database_agent -User ayda_verify_reader -Sql 'SELECT 1;' -CaptureOnly -AllowFailure -Extra @('-v','VERBOSITY=verbose')
    if ($denied.ExitCode -ne 2 -or $denied.Output -notmatch 'permission denied for database "ask_your_database_agent"') { throw 'LOGIN-04 expected application-database CONNECT permission rejection for real reader login, not another connection failure.' }
    Write-Host 'LOGIN-04: reader application-database connection correctly rejected.'
}

try {
    $null = New-Item -ItemType Directory -Path $root
    $created = $true
    $acl = Get-Acl -LiteralPath $root
    $acl.SetAccessRuleProtection($true, $false)
    $identity = [Security.Principal.WindowsIdentity]::GetCurrent().User
    $rule = New-Object Security.AccessControl.FileSystemAccessRule($identity, 'FullControl', 'ContainerInherit,ObjectInherit', 'None', 'Allow')
    $acl.SetAccessRule($rule)
    Set-Acl -LiteralPath $root -AclObject $acl
    [IO.File]::WriteAllText($marker, $runId)
    Write-Host "Disposable verification artifacts: $root"
    Get-ChildItem Env: | Where-Object { $_.Name -match '^PG' -or $_.Name -eq 'AYDA_VERIFICATION_PASSWORD' } | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }
    $env:AYDA_VERIFICATION_PASSWORD = [guid]::NewGuid().ToString('N') + [guid]::NewGuid().ToString('N')
    $env:PGPASSWORD = $env:AYDA_VERIFICATION_PASSWORD
    $env:PGSSLMODE = 'disable'
    $env:PGCONNECT_TIMEOUT = '5'
    $env:PGAPPNAME = 'ayda-disposable-verification'
    $env:PGCLIENTENCODING = 'UTF8'
    [IO.File]::WriteAllText($passwordFile, $env:PGPASSWORD + "`n", (New-Object Text.UTF8Encoding($false)))
    $result = Invoke-Pg -Tool initdb -Arguments @('-D',$data,'-U','ayda_verify_admin','--encoding=UTF8','--locale=C','--auth-host=scram-sha-256','--auth-local=scram-sha-256',"--pwfile=$passwordFile")
    if ($result.ExitCode -ne 0) { throw 'initdb failed; no existing cluster will be used.' }
    Remove-Item -LiteralPath $passwordFile
    $listener = New-Object Net.Sockets.TcpListener([Net.IPAddress]::Loopback, 0)
    try { $listener.Start(); $port = $listener.LocalEndpoint.Port } finally { $listener.Stop() }
    $startAttempted = $true
    $stopped = $false
    $result = Invoke-Pg -Tool pg_ctl -Arguments @('-D',$data,'-l',$serverLog,'-o',"-h 127.0.0.1 -p $port -c ayda.verification_token=$runId",'-w','start')
    if ($result.ExitCode -ne 0) { throw 'Private PostgreSQL startup failed; refusing to use any other endpoint.' }
    $identityCheck = Invoke-Sql -Database postgres -Sql "SELECT current_setting('data_directory') = :'verification_data_dir' AND current_setting('ayda.verification_token') = :'verification_token';" -Extra @('-qAt') -CaptureOnly
    if ($identityCheck.Output.Trim() -ne 't') { throw 'Private PostgreSQL identity mismatch.' }
    foreach ($step in $bootstrap) {
        Write-Host "BOOTSTRAP: $($step[1]) on $($step[0])"
        $null = Invoke-Sql -Database $step[0] -File (Join-Path $scripts $step[1])
    }
    $loginSql = @'
\getenv verification_password AYDA_VERIFICATION_PASSWORD
CREATE ROLE ayda_verify_reader LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'verification_password';
CREATE ROLE ayda_verify_writer LOGIN INHERIT NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS PASSWORD :'verification_password';
GRANT ai_readonly TO ayda_verify_reader;
GRANT ai_target_writer TO ayda_verify_writer;
'@
    $null = Invoke-Sql -Database postgres -Sql $loginSql
    Invoke-Smoke
    $canary = @'
SET ROLE ayda_backend;
DO $$
DECLARE u bigint; m bigint; w bigint; q bigint; write_q bigint; b bytea := decode('01','hex');
BEGIN
    INSERT INTO application.users(sign_in_identifier,password_hash) VALUES ('__rerun_canary__','$argon2id$structural-only') RETURNING user_id INTO u;
    INSERT INTO application.users(sign_in_identifier,password_hash) VALUES ('__rerun_member__','$argon2id$structural-only') RETURNING user_id INTO m;
    INSERT INTO application.workspaces(name,owner_id,state) VALUES ('__rerun_canary__',u,'active') RETURNING workspace_id INTO w;
    INSERT INTO application.database_connections(workspace_id,host,port,database_name,owner_username,owner_password_encrypted,status)
    VALUES (w,'test.invalid',5432,'fixture','writer',b,'connected');
    INSERT INTO application.invitations(workspace_id,key_hash) VALUES (w,decode(repeat('99',32),'hex'));
    INSERT INTO application.access_requests(workspace_id,user_id,status,decided_at,decider_id) VALUES (w,m,'approved',now(),u);
    INSERT INTO application.memberships(workspace_id,user_id,role) VALUES (w,m,'regular_user');
    INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted,sql_encrypted,operation,status,execution_started_at,execution_finished_at,duration_ms)
    VALUES ('50000000-0000-4000-8000-000000000002',w,u,b,b,'select','succeeded',now(),now(),0) RETURNING query_record_id INTO q;
    INSERT INTO application.query_results(query_record_id,result_encrypted,row_count,stored_bytes,truncated) VALUES (q,b,1,1,false);
    INSERT INTO application.query_records(request_id,workspace_id,user_id,question_encrypted,sql_encrypted,operation,status)
    VALUES ('50000000-0000-4000-8000-000000000003',w,u,b,b,'update','awaiting_confirmation') RETURNING query_record_id INTO write_q;
    INSERT INTO application.write_confirmations(confirmation_id,query_record_id,workspace_id,owner_id,configuration_version,statement_encrypted,operation,target_table_encrypted,previewed_count,sample_encrypted,bulk,expires_at)
    VALUES ('50000000-0000-4000-8000-000000000003',write_q,w,u,1,b,'update',b,1,b,false,now()+interval '1 day');
    INSERT INTO application.audit_events(actor_id,workspace_id,event_type,correlation_id) VALUES (u,w,'__rerun_canary__','50000000-0000-4000-8000-000000000001');
END $$;
'@
    $null = Invoke-Sql -Database ask_your_database_agent -Sql $canary
    $targetTables = @('categories','customers','inventory','inventory_movements','order_items','orders','payments','products')
    $appTables = @('access_requests','audit_events','database_connections','invitations','memberships','query_records','query_results','users','workspaces','write_confirmations')
    $targetBefore = Get-DataSnapshot ask_your_database app $targetTables
    $appBefore = Get-DataSnapshot ask_your_database_agent application $appTables
    $seedFailure = Invoke-Sql -Database ask_your_database -File (Join-Path $scripts '06_seed_data.sql') -AllowFailure -CaptureOnly
    if ($seedFailure.ExitCode -ne 3 -or $seedFailure.Output -notmatch 'Seed aborted:') { throw 'RERUN-01 seed rerun did not fail for the expected populated-fixture guard.' }
    if ($targetBefore -cne (Get-DataSnapshot ask_your_database app $targetTables)) { throw 'RERUN-01 rejected seed changed data or sequences.' }
    foreach ($step in $bootstrap) {
        if ($step[1] -eq '06_seed_data.sql') { continue }
        Write-Host "RERUN-02: $($step[1])"
        $null = Invoke-Sql -Database $step[0] -File (Join-Path $scripts $step[1])
    }
    if ($targetBefore -cne (Get-DataSnapshot ask_your_database app $targetTables) -or
        $appBefore -cne (Get-DataSnapshot ask_your_database_agent application $appTables)) { throw 'RERUN-02 bootstrap rerun changed persistent data or sequences.' }
    Invoke-Smoke
    $testsSucceeded = $true
} finally {
    if ($startAttempted) {
        try {
            $status = Invoke-Pg -Tool pg_ctl -Arguments @('-D',$data,'status')
            if ($status.ExitCode -eq 0) {
                $stop = Invoke-Pg -Tool pg_ctl -Arguments @('-D',$data,'-m','fast','-w','stop')
                $stopped = $stop.ExitCode -eq 0
            } elseif ($status.ExitCode -eq 3) { $stopped = $true }
        } catch { Write-Warning "Could not confirm private-cluster shutdown: $_" }
    }
    Get-ChildItem Env: | Where-Object { $_.Name -match '^PG' -or $_.Name -eq 'AYDA_VERIFICATION_PASSWORD' } | ForEach-Object { [Environment]::SetEnvironmentVariable($_.Name, $null, 'Process') }
    foreach ($name in $savedEnvironment.Keys) { [Environment]::SetEnvironmentVariable($name, $savedEnvironment[$name], 'Process') }
    if ($created -and (Test-Path -LiteralPath $passwordFile)) { Remove-Item -LiteralPath $passwordFile }
    if ($RemoveArtifacts -and $created -and $stopped -and (Test-Path -LiteralPath $marker) -and [IO.File]::ReadAllText($marker) -eq $runId) {
        Remove-Item -LiteralPath $root -Recurse -Force
        Write-Host 'Removed this run''s stopped disposable cluster and logs.'
    } elseif ($created) { Write-Host "Artifacts retained: $root" }
    if (-not $stopped) { throw "Private cluster shutdown not confirmed. Do not remove $root until pg_ctl -D `"$data`" status confirms it is stopped." }
}
if ($testsSucceeded) { Write-Host 'LIVE VERIFICATION PASSED: bootstrap, SQL assertions, login probes, guarded seed rejection, data/sequence-preserving rerun, repeated assertions and cluster shutdown.' }
