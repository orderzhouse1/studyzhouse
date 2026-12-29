#!/usr/bin/env python3
"""Offline contract verifier. No networking or real credentials."""
import json, hashlib, hmac
from pathlib import Path
r=Path(__file__).resolve().parent
vectors=json.loads((r/'fixtures/signature-vectors.json').read_text())['vectors']
for v in vectors:
    body_hash=hashlib.sha256(v['rawBody'].encode('utf-8')).hexdigest()
    canonical='\n'.join(['v1',v['method'],v['externalPath'],v['timestamp'],v['nonce'],body_hash])
    signature='v1='+hmac.new(v['testOnlySecretUtf8'].encode('utf-8'),canonical.encode('utf-8'),hashlib.sha256).hexdigest()
    assert body_hash==v['bodySha256'] and canonical==v['canonicalString'] and hmac.compare_digest(signature,v['signature']), v['name']
print(f'{len(vectors)}/{len(vectors)} signature vectors OK (fixed test clock).')
try:
    from jsonschema import Draft202012Validator, FormatChecker
except ImportError:
    print('Optional jsonschema dependency missing; fixture schema verification skipped.')
else:
    index=json.loads((r/'fixtures/fixture-index.json').read_text())
    for name,meta in index.items():
        data=json.loads((r/'fixtures'/f'{name}.json').read_text())
        schema=json.loads((r/'schemas'/f"{meta['schema']}.schema.json").read_text())
        Draft202012Validator.check_schema(schema)
        Draft202012Validator(schema,format_checker=FormatChecker()).validate(data['data'] if meta['wrapped'] else data)
    s=json.loads((r/'schemas/qualification-snapshot.schema.json').read_text())
    validator=Draft202012Validator(s,format_checker=FormatChecker())
    negative=json.loads((r/'fixtures/rejected-snapshots.json').read_text())
    schema_cases=[x for x in negative if x['validationLayer']=='schema']
    for x in schema_cases:
        assert not validator.is_valid(x['body']), x['name']
    print(f'{len(index)}/{len(index)} positive fixtures valid; {len(schema_cases)}/{len(schema_cases)} structural negative fixtures rejected.')
    print('Semantic and stored-state negatives require both application implementations; see JOINT_ACCEPTANCE.md.')
