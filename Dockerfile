FROM python:3.12-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2
WORKDIR /kit
COPY registry/__init__.py registry/__main__.py registry/contracts.py registry/ledger.py registry/test_registry.py registry/
COPY registry/examples/01.json registry/examples/01.approval.json registry/examples/02.json registry/examples/02.approval.json registry/examples/
COPY replay/snapshots.py replay/01.json replay/02.json replay/overview.json replay/
COPY reproduce/__init__.py reproduce/__main__.py reproduce/check.py reproduce/demo.py reproduce/expected.json reproduce/
USER 65532:65532
ENTRYPOINT ["python", "-B", "-X", "utf8", "-m", "reproduce"]
CMD ["demo"]
