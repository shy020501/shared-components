// Compile with noUncheckedSideEffectImports. A global "*.css" declaration
// would swallow this error and make TypeScript report an unused directive.
import { AppLayout } from "@shared-components/app-layout";
// @ts-expect-error The host stylesheet does not exist.
import "./missing-host-style.css";
void AppLayout;
