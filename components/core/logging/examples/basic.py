from shared_logging import create_logger

logger = create_logger("worker", redact_keys=["session"])
try:
    logger.log("DEBUG", "queued")
    logger.log("INFO", "completed", rows=[{"count": 3, "Session": None, "TOKEN": None}])
finally:
    logger.close()
