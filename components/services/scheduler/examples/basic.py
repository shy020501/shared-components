from datetime import datetime, timedelta, timezone
from threading import Event

from shared_scheduler import LocalScheduler

ready = Event()
scheduler = LocalScheduler()
try:
    scheduler.add("notify", ready.set, datetime.now(timezone.utc) + timedelta(milliseconds=50))
    scheduler.start()
    if not ready.wait(5):
        raise TimeoutError("scheduled callback did not run")
finally:
    scheduler.shutdown()

print("예약한 알림을 받았습니다.")
