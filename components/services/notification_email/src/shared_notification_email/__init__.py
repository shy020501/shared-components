"""Single-message submission with per-recipient outcomes."""

from ._message import Email, MemorySender, RecipientResult, Sender, SendResult
from ._smtp import SmtpSender

__all__ = ["Email", "MemorySender", "RecipientResult", "SendResult", "Sender", "SmtpSender"]
