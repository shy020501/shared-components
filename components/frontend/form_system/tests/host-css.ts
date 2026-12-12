import { Form } from "@shared-components/form-system";

// @ts-expect-error A missing host stylesheet must still fail resolution.
import "./missing-host-style.css";

void Form;
