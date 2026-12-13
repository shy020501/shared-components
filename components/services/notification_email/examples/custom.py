"""Inject a sender and reconcile uncertain recipients without resubmission."""

from shared_notification_email import (
    Email,
    MemorySender,
    RecipientResult,
    Sender,
    SendResult,
    SmtpSender,
)


def notify(sender: Sender) -> tuple[int, ...]:
    message = Email(
        "from@example.invalid",
        ("first@example.invalid", "second@example.invalid"),
        "처리 결과",
        "처리가 끝났습니다.",
        html="<p>처리가 끝났습니다.</p>",
    )
    result = sender.send(message)
    return tuple(r.index for r in result.recipients if r.status == "unknown")


class LostReceipt:
    def send(self, message: Email) -> SendResult:
        assert message.html and len(message.recipients) == 2
        return SendResult(
            "unknown",
            (RecipientResult(0, "rejected", 550), RecipientResult(1, "unknown", None)),
            "data",
        )


if __name__ == "__main__":
    assert notify(MemorySender()) == ()
    assert notify(LostReceipt()) == (1,)
    # Construct the production adapter without opening a connection.
    configured: Sender = SmtpSender("mail.example.invalid", 587, security="starttls", timeout=5)
    print("unknown index 1")
