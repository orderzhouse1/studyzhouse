# Shared integration handoff | V1-U1

Read CONTRACT_V1.md first. Both teams must use these same files rather than their individual Phase 01 proposals. Phase 02 isolated implementation and joint testing only. Product-policy choices are recommendations until owner approval; no production deployment or paid calls.

- `schemas/`: strict Draft 2020-12 JSON schemas for the wire protocol.
- `fixtures/`: synthetic request/response, positive/negative event and fixed-clock HMAC vectors; never use sample keys or identities in production.
- `verify_vectors.py`: offline signing and optional JSON-schema fixture checks.
- `JOINT_ACCEPTANCE.md`: cross-system test matrix; it is a plan, not test results.
- `SHA256SUMS.txt`: internal file integrity manifest.

Run `python verify_vectors.py` (optional Python jsonschema for structural fixture checks); also run independent Node implementations against the same vectors and real HTTP tests. State, timestamp, origin, counts, error precedence and eligibility checks require application logic beyond JSON Schema.
