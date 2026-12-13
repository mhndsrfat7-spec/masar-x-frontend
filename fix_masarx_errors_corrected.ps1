# Masar X targeted TypeScript fixes.
# This script changes only:
#   1. tsconfig.json: adds the exclude entries listed in the original script.
#   2. src/i18n/locales/ar.ts and en.ts: removes earlier duplicate
#      downloadInvoiceBtn properties from the same object literal, keeping the last.
# It does not install packages, change application code, or run formatters.

[CmdletBinding()]
param(
    [string]$ProjectPath = (Get-Location).Path,
    [switch]$SkipVerify
)

$ErrorActionPreference = 'Stop'

function Write-Step([string]$Message) {
    Write-Host ''
    Write-Host "== $Message ==" -ForegroundColor Cyan
}

function Write-Ok([string]$Message) {
    Write-Host "[OK] $Message" -ForegroundColor Green
}

function Write-Warn([string]$Message) {
    Write-Host "[WARN] $Message" -ForegroundColor Yellow
}

function Write-Fail([string]$Message) {
    Write-Host "[ERROR] $Message" -ForegroundColor Red
}

$helperPath = $null
$backupRecords = @()
$writtenTargets = @()
$tempFiles = @()

try {
    $resolvedProject = (Resolve-Path -LiteralPath $ProjectPath -ErrorAction Stop).Path
    $packageJson = Join-Path $resolvedProject 'package.json'
    $tsconfigJson = Join-Path $resolvedProject 'tsconfig.json'

    if (-not (Test-Path -LiteralPath $packageJson -PathType Leaf)) {
        throw "package.json was not found. ProjectPath must be the frontend project root: $resolvedProject"
    }
    if (-not (Test-Path -LiteralPath $tsconfigJson -PathType Leaf)) {
        throw "tsconfig.json was not found: $tsconfigJson"
    }

    $nodeCommand = Get-Command node -ErrorAction SilentlyContinue
    if ($null -eq $nodeCommand) {
        throw 'Node.js was not found in PATH. No project files have been changed.'
    }

    Write-Host "Project: $resolvedProject"
    Write-Host 'Preflight: checking the exact target files before writing anything.'

    # TypeScript is used only as a parser here. No packages are installed or updated.
    $nodeScript = @'
'use strict';

const fs = require('fs');
const path = require('path');

function fail(message) {
  throw new Error(message);
}

function getDiagnosticText(ts, diagnostics) {
  return diagnostics.map((d) => {
    const message = ts.flattenDiagnosticMessageText(d.messageText, '\n');
    if (d.file && typeof d.start === 'number') {
      const pos = d.file.getLineAndCharacterOfPosition(d.start);
      return `${d.file.fileName}:${pos.line + 1}:${pos.character + 1}: ${message}`;
    }
    return message;
  }).join('\n');
}

function getPropertyName(ts, name) {
  if (ts.isIdentifier(name) || ts.isStringLiteral(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return null;
}

function detectNewline(text) {
  return text.includes('\r\n') ? '\r\n' : '\n';
}

function addMissingExcludeEntries(ts, filePath, originalText, requiredEntries) {
  const source = ts.parseJsonText(filePath, originalText);
  if (source.parseDiagnostics && source.parseDiagnostics.length) {
    fail(`tsconfig.json is not valid JSON/JSONC:\n${getDiagnosticText(ts, source.parseDiagnostics)}`);
  }

  const statement = source.statements.find((item) => ts.isExpressionStatement(item));
  const root = statement && statement.expression;
  if (!root || !ts.isObjectLiteralExpression(root)) {
    fail('tsconfig.json must contain a top-level JSON object.');
  }

  const excludeProperties = root.properties.filter((property) =>
    ts.isPropertyAssignment(property) && getPropertyName(ts, property.name) === 'exclude'
  );

  if (excludeProperties.length > 1) {
    fail('tsconfig.json contains more than one top-level exclude property. No changes were made.');
  }

  const newline = detectNewline(originalText);
  const jsonValues = requiredEntries.map((value) => JSON.stringify(value));
  let updatedText = originalText;

  if (excludeProperties.length === 1) {
    const excludeProperty = excludeProperties[0];
    const arrayNode = excludeProperty.initializer;
    if (!ts.isArrayLiteralExpression(arrayNode)) {
      fail('The top-level tsconfig.json exclude property is not an array. It was left unchanged.');
    }

    const existingValues = [];
    for (const element of arrayNode.elements) {
      if (!ts.isStringLiteral(element)) {
        fail('The tsconfig.json exclude array contains a non-string entry. It was left unchanged.');
      }
      existingValues.push(element.text);
    }

    const missing = requiredEntries.filter((entry) => !existingValues.includes(entry));
    if (missing.length === 0) {
      return { text: originalText, added: [] };
    }

    const values = missing.map((value) => JSON.stringify(value));
    const arrayStart = arrayNode.getStart(source);
    const arrayClose = arrayNode.getEnd() - 1;

    if (arrayNode.elements.length > 0) {
      const firstElementStart = arrayNode.elements[0].getStart(source);
      const lineStart = originalText.lastIndexOf('\n', firstElementStart - 1) + 1;
      const prefix = originalText.slice(lineStart, firstElementStart);
      let insertion;

      if (/^[\t ]*$/.test(prefix) && originalText.slice(arrayStart, firstElementStart).includes('\n')) {
        insertion = values.join(',' + newline + prefix) + ',' + newline + prefix;
      } else {
        insertion = values.join(', ') + ', ';
      }

      updatedText = originalText.slice(0, firstElementStart) + insertion + originalText.slice(firstElementStart);
      return { text: updatedText, added: missing };
    }

    const innerText = originalText.slice(arrayStart + 1, arrayClose);
    if (innerText.trim().length === 0) {
      const closeLineStart = originalText.lastIndexOf('\n', arrayClose - 1) + 1;
      const closeIndent = originalText.slice(closeLineStart, arrayClose);

      if (innerText.includes('\n') && /^[\t ]*$/.test(closeIndent)) {
        const childIndent = closeIndent + (closeIndent.includes('\t') ? '\t' : '  ');
        const insertion = values.map((value) => childIndent + value).join(',' + newline) + newline;
        updatedText = originalText.slice(0, closeLineStart) + insertion + originalText.slice(closeLineStart);
      } else {
        updatedText = originalText.slice(0, arrayClose) + values.join(', ') + originalText.slice(arrayClose);
      }
      return { text: updatedText, added: missing };
    }

    // The array has comments but no values. Add the entries before those comments.
    const closeLineStart = originalText.lastIndexOf('\n', arrayClose - 1) + 1;
    const closeIndent = originalText.slice(closeLineStart, arrayClose);
    let insertion;
    if (innerText.includes('\n') && /^[\t ]*$/.test(closeIndent)) {
      const childIndent = closeIndent + (closeIndent.includes('\t') ? '\t' : '  ');
      insertion = newline + childIndent + values.join(',' + newline + childIndent) + ',';
    } else {
      insertion = values.join(', ') + ', ';
    }
    updatedText = originalText.slice(0, arrayStart + 1) + insertion + originalText.slice(arrayStart + 1);
    return { text: updatedText, added: missing };
  }

  // No exclude property exists. Insert one at the beginning of the root object,
  // leaving all existing properties and comments in place.
  const rootOpen = root.getStart(source);
  const rootClose = root.getEnd() - 1;
  const rootBody = originalText.slice(rootOpen + 1, rootClose);
  const isMultiline = rootBody.includes('\n');
  let propertyIndent = '  ';

  if (root.properties.length > 0) {
    const firstPropertyStart = root.properties[0].getStart(source);
    const lineStart = originalText.lastIndexOf('\n', firstPropertyStart - 1) + 1;
    const candidate = originalText.slice(lineStart, firstPropertyStart);
    if (/^[\t ]*$/.test(candidate)) {
      propertyIndent = candidate;
    }
  } else {
    const closeLineStart = originalText.lastIndexOf('\n', rootClose - 1) + 1;
    const closeIndent = originalText.slice(closeLineStart, rootClose);
    if (/^[\t ]*$/.test(closeIndent)) {
      propertyIndent = closeIndent + (closeIndent.includes('\t') ? '\t' : '  ');
    }
  }

  const propertyText = '"exclude": [' + jsonValues.join(', ') + ']';
  const hasExistingProperties = root.properties.length > 0;
  const insertion = isMultiline
    ? newline + propertyIndent + propertyText + (hasExistingProperties ? ',' : '')
    : ' ' + propertyText + (hasExistingProperties ? ',' : '');

  updatedText = originalText.slice(0, rootOpen + 1) + insertion + originalText.slice(rootOpen + 1);
  return { text: updatedText, added: requiredEntries };
}

function findDuplicateLocaleProperties(ts, filePath, originalText) {
  const source = ts.createSourceFile(filePath, originalText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
  if (source.parseDiagnostics && source.parseDiagnostics.length) {
    fail(`${filePath} could not be safely parsed:\n${getDiagnosticText(ts, source.parseDiagnostics)}`);
  }

  const rawRanges = [];
  let duplicateGroupCount = 0;
  let removedPropertyCount = 0;

  function visit(node) {
    if (ts.isObjectLiteralExpression(node)) {
      const matches = node.properties.filter((property) =>
        ts.isPropertyAssignment(property) && getPropertyName(ts, property.name) === 'downloadInvoiceBtn'
      );

      if (matches.length > 1) {
        duplicateGroupCount += 1;
        const earlierMatches = matches.slice(0, -1);
        for (const property of earlierMatches) {
          const start = property.getStart(source);
          const end = property.getEnd();
          const lineStart = originalText.lastIndexOf('\n', start - 1) + 1;
          const nextNewline = originalText.indexOf('\n', end);
          const lineEnd = nextNewline === -1 ? originalText.length : nextNewline;
          const prefix = originalText.slice(lineStart, start);
          const suffix = originalText.slice(end, lineEnd);

          // Only remove a complete standalone property line (or multi-line value)
          // whose following comma is unambiguous. Otherwise fail closed.
          if (!/^[\t ]*$/.test(prefix) || !/^[\t \r]*,[\t \r]*$/.test(suffix)) {
            fail(`${filePath}: duplicate downloadInvoiceBtn property is not on a safely removable standalone line. No files were changed.`);
          }

          const rangeEnd = nextNewline === -1 ? lineEnd : nextNewline + 1;
          rawRanges.push({ start: lineStart, end: rangeEnd });
          removedPropertyCount += 1;
        }
      }
    }

    ts.forEachChild(node, visit);
  }

  visit(source);

  // A duplicate property can contain a nested object. If a whole outer duplicate
  // line-range is removed, nested edits inside it are unnecessary.
  rawRanges.sort((a, b) => a.start - b.start || b.end - a.end);
  const ranges = [];
  for (const range of rawRanges) {
    const containing = ranges.find((item) => item.start <= range.start && item.end >= range.end);
    if (containing) continue;
    const overlap = ranges.find((item) => range.start < item.end && range.end > item.start);
    if (overlap) {
      fail(`${filePath}: overlapping duplicate-property edits were detected. No files were changed.`);
    }
    ranges.push(range);
  }

  let updatedText = originalText;
  for (const range of ranges.slice().sort((a, b) => b.start - a.start)) {
    updatedText = updatedText.slice(0, range.start) + updatedText.slice(range.end);
  }

  if (updatedText !== originalText) {
    const check = ts.createSourceFile(filePath, updatedText, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS);
    if (check.parseDiagnostics && check.parseDiagnostics.length) {
      fail(`${filePath}: the proposed edit did not pass the TypeScript syntax check. No files were changed.`);
    }
  }

  return {
    text: updatedText,
    duplicateGroups: duplicateGroupCount,
    removedProperties: ranges.length
  };
}

function main() {
  const projectRoot = path.resolve(process.argv[2] || process.cwd());
  let ts;
  try {
    const tsPath = require.resolve('typescript', { paths: [projectRoot] });
    ts = require(tsPath);
  } catch (error) {
    fail('The project-local TypeScript package could not be found. Install state was not changed; no project files were written.');
  }

  const requiredExcludes = [
    'node_modules',
    'backend-v2.7.8-patch',
    'backend-integration',
    'agent-ctx',
    'docs',
    'tool-results'
  ];

  const changes = [];
  const skipped = [];

  const tsconfigPath = path.join(projectRoot, 'tsconfig.json');
  const tsconfigOriginal = fs.readFileSync(tsconfigPath, 'utf8');
  const tsconfigResult = addMissingExcludeEntries(ts, tsconfigPath, tsconfigOriginal, requiredExcludes);
  if (tsconfigResult.text !== tsconfigOriginal) {
    const validatedConfig = ts.parseJsonText(tsconfigPath, tsconfigResult.text);
    if (validatedConfig.parseDiagnostics && validatedConfig.parseDiagnostics.length) {
      fail(`The proposed tsconfig.json edit did not pass JSON/JSONC parsing:\n${getDiagnosticText(ts, validatedConfig.parseDiagnostics)}`);
    }
    changes.push({
      relativePath: 'tsconfig.json',
      contentBase64: Buffer.from(tsconfigResult.text, 'utf8').toString('base64'),
      reason: `Added only missing exclude entries: ${tsconfigResult.added.join(', ')}`
    });
  }

  const localeFiles = [
    path.join('src', 'i18n', 'locales', 'ar.ts'),
    path.join('src', 'i18n', 'locales', 'en.ts')
  ];

  for (const relativePath of localeFiles) {
    const absolutePath = path.join(projectRoot, relativePath);
    if (!fs.existsSync(absolutePath)) {
      skipped.push(`${relativePath} (not found)`);
      continue;
    }

    const originalText = fs.readFileSync(absolutePath, 'utf8');
    const result = findDuplicateLocaleProperties(ts, absolutePath, originalText);
    if (result.text !== originalText) {
      changes.push({
        relativePath,
        contentBase64: Buffer.from(result.text, 'utf8').toString('base64'),
        reason: `Removed ${result.removedProperties} earlier duplicate downloadInvoiceBtn property line(s); kept the last occurrence within each affected object literal.`
      });
    }
  }

  process.stdout.write(JSON.stringify({ changes, skipped }));
}

try {
  main();
} catch (error) {
  console.error(error && error.stack ? error.stack : String(error));
  process.exit(1);
}
'@

    $helperPath = Join-Path $env:TEMP ('masarx-targeted-fix-' + [Guid]::NewGuid().ToString('N') + '.cjs')
    $utf8NoBom = New-Object -TypeName System.Text.UTF8Encoding -ArgumentList $false
    [System.IO.File]::WriteAllText($helperPath, $nodeScript, $utf8NoBom)

    $nodeOutput = & $nodeCommand.Source $helperPath $resolvedProject 2>&1
    $nodeExitCode = $LASTEXITCODE

    if ($nodeExitCode -ne 0) {
        $details = ($nodeOutput | ForEach-Object { [string]$_ }) -join [Environment]::NewLine
        throw "Preflight failed. No project files have been changed.`n$details"
    }

    $jsonOutput = ($nodeOutput | ForEach-Object { [string]$_ }) -join [Environment]::NewLine
    $plan = $jsonOutput | ConvertFrom-Json
    $changes = @($plan.changes)

    foreach ($missingFile in @($plan.skipped)) {
        if ($missingFile) { Write-Warn "Skipped missing optional file: $missingFile" }
    }

    if ($changes.Count -eq 0) {
        Write-Ok 'The listed fixes are already present. No project files need to be changed.'
    } else {
        Write-Step 'Creating timestamped backups'
        $backupStamp = Get-Date -Format 'yyyyMMdd-HHmmss-fff'

        # Back up every target before writing any target.
        foreach ($change in $changes) {
            $targetPath = Join-Path $resolvedProject ([string]$change.relativePath)
            if (-not (Test-Path -LiteralPath $targetPath -PathType Leaf)) {
                throw "A planned target file disappeared before writing: $targetPath"
            }

            $backupPath = $targetPath + '.bak.' + $backupStamp
            Copy-Item -LiteralPath $targetPath -Destination $backupPath -ErrorAction Stop
            $backupRecords += [PSCustomObject]@{
                Target = $targetPath
                Backup = $backupPath
            }
            Write-Ok "Backup created: $backupPath"
        }

        Write-Step 'Applying only the listed fixes'
        try {
            foreach ($change in $changes) {
                $targetPath = Join-Path $resolvedProject ([string]$change.relativePath)
                $bytes = [Convert]::FromBase64String([string]$change.contentBase64)
                $tempPath = $targetPath + '.' + [Guid]::NewGuid().ToString('N') + '.tmp'
                $tempFiles += $tempPath

                [System.IO.File]::WriteAllBytes($tempPath, $bytes)
                Move-Item -LiteralPath $tempPath -Destination $targetPath -Force -ErrorAction Stop
                $writtenTargets += $targetPath
                Write-Ok "$($change.relativePath): $($change.reason)"
            }
        } catch {
            Write-Fail 'A write failed. Restoring every target that had already been changed.'
            for ($rollbackIndex = $writtenTargets.Count - 1; $rollbackIndex -ge 0; $rollbackIndex--) {
                $targetPath = $writtenTargets[$rollbackIndex]
                $record = $backupRecords | Where-Object { $_.Target -eq $targetPath } | Select-Object -First 1
                if ($record) {
                    Copy-Item -LiteralPath $record.Backup -Destination $targetPath -Force -ErrorAction SilentlyContinue
                }
            }
            throw
        }
    }

    if (-not $SkipVerify) {
        Write-Step 'Verification: npx tsc --noEmit'
        $npxCommand = Get-Command npx.cmd -ErrorAction SilentlyContinue
        if ($null -eq $npxCommand) {
            $npxCommand = Get-Command npx -ErrorAction SilentlyContinue
        }

        if ($null -eq $npxCommand) {
            Write-Warn 'npx was not found. The listed edits were applied, but TypeScript verification was skipped.'
        } else {
            $tscOutput = & $npxCommand.Source tsc --noEmit 2>&1
            $tscExitCode = $LASTEXITCODE
            if ($tscOutput) {
                $tscOutput | ForEach-Object { Write-Host ([string]$_) }
            }

            if ($tscExitCode -eq 0) {
                Write-Ok 'TypeScript verification passed: 0 compiler errors.'
            } else {
                Write-Warn "TypeScript verification returned exit code $tscExitCode. The targeted edits remain in place; other errors, if any, were not modified."
            }
        }
    } else {
        Write-Warn 'Verification was skipped because -SkipVerify was supplied.'
    }

    Write-Host ''
    Write-Host 'Finished. Only the original script targets were eligible for modification.' -ForegroundColor Green
    if ($backupRecords.Count -gt 0) {
        Write-Host 'Backup files:'
        foreach ($record in $backupRecords) {
            Write-Host "  $($record.Backup)"
        }
    }
}
catch {
    Write-Fail $_.Exception.Message
    exit 1
}
finally {
    foreach ($tempPath in $tempFiles) {
        if (Test-Path -LiteralPath $tempPath) {
            Remove-Item -LiteralPath $tempPath -Force -ErrorAction SilentlyContinue
        }
    }
    if ($helperPath -and (Test-Path -LiteralPath $helperPath)) {
        Remove-Item -LiteralPath $helperPath -Force -ErrorAction SilentlyContinue
    }
}
