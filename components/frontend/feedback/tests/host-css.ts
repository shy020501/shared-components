import { Alert } from "@shared-components/feedback";

// @ts-expect-error A component must not hide errors for missing host stylesheets.
import "./missing-host-style.css";
void Alert;
