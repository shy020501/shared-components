"""Submit to an in-memory recorder only."""

from shared_notification_email import Email, MemorySender

message = Email("from@example.invalid", ("to@example.invalid",), "확인", "접수")
sender = MemorySender()
result = sender.send(message)

assert result.status == "accepted" and result.error is None
assert result.recipients[0].status == "accepted"
assert result.recipients[0].smtp_code is None
assert sender.messages == (message,)
print(result.status)
