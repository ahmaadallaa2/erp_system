"""The Fatoora API of ZATCA."""

import base64
import json

import httpx

BASE = "https://gw-fatoora.zatca.gov.sa/e-invoicing/"
PATHS = {"sandbox": "developer-portal", "simulation": "simulation", "production": "core"}
TIMEOUT = 30


class Unreachable(Exception):
    """No answer that says anything about the document: the same document can be sent again."""


class Refused(Exception):
    def __init__(self, status, messages):
        super().__init__("; ".join(messages) or f"ZATCA answered {status}.")
        self.status, self.messages = status, messages


class Fatoora:
    def __init__(self, environment, token="", secret="", transport=None):
        self.base = BASE + PATHS[environment]
        self.token, self.secret, self.transport = token, secret, transport

    def compliance_certificate(self, request, otp):
        return self._certificate("/compliance", {"csr": request}, {"OTP": otp})

    def production_certificate(self, request_id):
        return self._certificate("/production/csids", {"compliance_request_id": str(request_id)}, {})

    def check(self, signed_hash, uuid, xml):
        """Tries a document with the certificate of the onboarding. It is not an invoice yet."""
        return self._document("/compliance/invoices", signed_hash, uuid, xml, {})

    def report(self, signed_hash, uuid, xml):
        return self._document("/invoices/reporting/single", signed_hash, uuid, xml, {"Clearance-Status": "0"})

    def clear(self, signed_hash, uuid, xml):
        return self._document("/invoices/clearance/single", signed_hash, uuid, xml, {"Clearance-Status": "1"})

    def _certificate(self, path, body, headers):
        status, answer = self._post(path, body, headers)
        if status != 200 or not answer.get("binarySecurityToken"):
            raise Refused(status, messages_of(answer))
        return answer

    def _document(self, path, signed_hash, uuid, xml, headers):
        body = {
            "invoiceHash": signed_hash,
            "uuid": str(uuid),
            "invoice": base64.b64encode(xml.encode()).decode(),
        }
        status, answer = self._post(path, body, headers)
        # 200 accepted, 202 accepted with warnings, 400 refused. A 409 says that it was sent before.
        if status not in (200, 202, 400, 409):
            raise Unreachable(f"ZATCA answered {status}: {'; '.join(messages_of(answer))}"[:500])
        return status, answer

    def _post(self, path, body, headers):
        headers = {"Accept-Version": "V2", "Accept-Language": "en", "Accept": "application/json", **headers}
        auth = (self.token, self.secret) if self.token else None
        try:
            with httpx.Client(timeout=TIMEOUT, transport=self.transport) as http:
                reply = http.post(self.base + path, json=body, headers=headers, auth=auth)
        except httpx.HTTPError as exc:
            raise Unreachable(f"ZATCA could not be reached: {type(exc).__name__}.") from exc
        try:
            answer = reply.json()
        except json.JSONDecodeError:
            answer = {}
        return reply.status_code, answer if isinstance(answer, dict) else {"errors": answer}


def messages_of(answer) -> list[str]:
    """Warnings and errors as "CODE: text", from any of the shapes the API answers in."""
    results = answer.get("validationResults") or {}
    found = []
    for item in [
        *(results.get("errorMessages") or []),
        *(results.get("warningMessages") or []),
        *(answer.get("errors") or []),
    ]:
        if isinstance(item, dict):
            found.append(": ".join(str(item[key]) for key in ("code", "message") if item.get(key)))
        else:
            found.append(str(item))
    if not found and answer.get("message"):
        found.append(str(answer["message"]))
    return found
