// Sample file used to demonstrate the SRF pruner.
// Run:  npx tsx bin/srf.ts --prompt "Change the Pix flow in PaymentGateway" --files "examples/payment.ts"

import { bankAPI } from "./bankApi.js";
import type { PaymentStatus } from "./types.js";

export class PaymentGateway {
  private retries = 3;

  public validateCredentials(): boolean {
    // Imagine 50 lines of complex cryptography / credential validation here.
    const a = 1 + 1;
    const b = a * 42;
    const check = b > 0 && this.retries > 0;
    return check;
  }

  public async processPix(amount: number): Promise<PaymentStatus> {
    const status = await bankAPI.trigger(amount);
    return status;
  }

  public refund(transactionId: string): void {
    // Unrelated to the Pix change: should be omitted.
    bankAPI.reverse(transactionId);
  }
}

export function formatCurrency(value: number): string {
  // Unrelated helper: should be omitted.
  return new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" }).format(value);
}
