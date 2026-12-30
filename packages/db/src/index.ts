import type { FieldInputTypes } from "../prisma/contract.d";
import type { Models } from "../prisma/contract.d";

export type { Models };
export type { Shape } from "@prisma/orm-postgres/components/runtime";
export { all, and, or } from "@prisma/orm-postgres/orm-client";
export { createPrismaClient, type PrismaClient, type TransactionClient } from "./client";

type Row<T> = { -readonly [K in keyof T]: T[K] };

export type Account = Row<FieldInputTypes["public"]["Account"]>;
export type RecurringItem = Row<FieldInputTypes["public"]["RecurringItem"]>;
export type RecurringItemAmountChange = Row<FieldInputTypes["public"]["RecurringItemAmountChange"]>;
export type CreditCard = Row<FieldInputTypes["public"]["CreditCard"]>;
export type CreditCardAssumption = Row<FieldInputTypes["public"]["CreditCardAssumption"]>;
export type CreditCardGoal = Row<FieldInputTypes["public"]["CreditCardGoal"]>;
export type CreditCardGoalTier = Row<FieldInputTypes["public"]["CreditCardGoalTier"]>;
export type CreditCardGoalAmount = Row<FieldInputTypes["public"]["CreditCardGoalAmount"]>;
export type CreditCardMonthlyUsage = Row<FieldInputTypes["public"]["CreditCardMonthlyUsage"]>;
export type Subscription = Row<FieldInputTypes["public"]["Subscription"]>;
export type SubscriptionAmountChange = Row<FieldInputTypes["public"]["SubscriptionAmountChange"]>;
export type SalaryRecord = Row<FieldInputTypes["public"]["SalaryRecord"]>;
export type Donation = Row<FieldInputTypes["public"]["Donation"]>;
export type CreditCardBilling = Row<FieldInputTypes["public"]["CreditCardBilling"]>;
export type CreditCardItem = Row<FieldInputTypes["public"]["CreditCardItem"]>;
export type Loan = Row<FieldInputTypes["public"]["Loan"]>;
export type Transaction = Row<FieldInputTypes["public"]["Transaction"]>;
export type Person = Row<FieldInputTypes["public"]["Person"]>;
export type TransactionSplit = Row<FieldInputTypes["public"]["TransactionSplit"]>;
export type SplitShare = Row<FieldInputTypes["public"]["SplitShare"]>;
export type Settlement = Row<FieldInputTypes["public"]["Settlement"]>;
export type SettlementAllocation = Row<FieldInputTypes["public"]["SettlementAllocation"]>;
export type Setting = Row<FieldInputTypes["public"]["Setting"]>;
export type AuthSession = Row<FieldInputTypes["public"]["AuthSession"]>;
export type ApiToken = Row<FieldInputTypes["public"]["ApiToken"]>;
export type FurusatoSimulationInput = Row<FieldInputTypes["public"]["FurusatoSimulationInput"]>;

export type TransactionType = Transaction["type"];
export type RecurringItemType = RecurringItem["type"];
export type DateShiftPolicy = Loan["dateShiftPolicy"];
export type LoanPaymentMethod = Loan["paymentMethod"];
