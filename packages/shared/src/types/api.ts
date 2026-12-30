import type {
  Account,
  BillingMonth,
  CardAmountStatus,
  CardGoal,
  CardGoalEntryStatus,
  CardGoalKind,
  CardGoalTier,
  CardGoalTierMode,
  CardMonthlyUsage,
  CreditCard,
  DateShiftPolicy,
  Donation,
  ForecastEventSource,
  ForecastEvent,
  Loan,
  LoanPaymentMethod,
  Person,
  Recurrence,
  RecurringItem,
  RecurringItemType,
  SalaryRecord,
  SalaryRecordKind,
  Settlement,
  SettlementAllocation,
  SettlementKind,
  SplitMethod,
  SplitShare,
  SplitStatus,
  Subscription,
  Transaction,
  TransactionSplit,
  TransactionType,
} from "./domain";
import type { SupportedCurrencyCode } from "../constants/currency";
import type {
  DashboardPeriodPreset,
  TransactionDefaultPeriodPreset,
} from "../constants/settings";

export interface UiSettingsResponse {
  dashboardDefaultPeriod: DashboardPeriodPreset;
  transactionsDefaultPeriod: TransactionDefaultPeriodPreset;
}

export interface DashboardResponse {
  totalBalance: number;
  minBalance: number;
  nextIncome: Pick<ForecastEvent, "id" | "date" | "description" | "amount" | "amountJpy" | "currencyCode"> | null;
  nextExpense: Pick<ForecastEvent, "id" | "date" | "description" | "amount" | "amountJpy" | "currencyCode"> | null;
  overdueForecast: ForecastEvent[];
  forecast: ForecastEvent[];
  accountForecasts: AccountForecast[];
}

export interface DashboardEventsResponse {
  forecast: ForecastEvent[];
  accountForecasts: Pick<AccountForecast, "accountId" | "accountName" | "events">[];
}

export interface DashboardExplainEvent {
  id: string;
  date: string;
  description: string;
  type: ForecastEvent["type"];
  source: ForecastEventSource;
  isAssumption: boolean;
  amountJpy: number;
  runningBalance: number;
}

export interface DashboardExplainSourceTotals {
  recurringIncomeJpy: number;
  recurringExpenseJpy: number;
  creditCardJpy: number;
  loanJpy: number;
  transferJpy: number;
}

export interface DashboardExplainResponse {
  date: string;
  accountId: string | null;
  startBalance: number;
  events: DashboardExplainEvent[];
  sourceTotals: DashboardExplainSourceTotals;
  finalBalance: number;
  assumptionEventCount: number;
}

export interface DashboardSimulationPayload {
  months?: number;
  applyOffset?: boolean;
  exclude?: {
    recurringItemIds?: string[];
    loanIds?: string[];
    creditCardIds?: string[];
  };
  cardAssumptionOverrides?: Array<{
    creditCardId: string;
    assumptionAmount: number;
  }>;
}

export interface DashboardSimulationSummary {
  minBalance: number;
  minBalanceDate: string | null;
  finalBalance: number;
  warningAccountCount: number;
}

export interface DashboardSimulationResponse {
  baseline: DashboardSimulationSummary;
  simulated: DashboardSimulationSummary;
  delta: {
    minBalance: number;
    finalBalance: number;
    warningAccountCount: number;
  };
}

export interface ConfirmForecastPayload {
  forecastEventId: string;
  amount: number;
  accountId?: string;
}

export interface CreateAccountPayload {
  name: string;
  balance: number;
  balanceOffset: number;
  currencyCode: SupportedCurrencyCode;
  exchangeRateToJpy: number;
  sortOrder: number;
}

export type UpdateAccountPayload = Omit<CreateAccountPayload, "balance">;

export interface ReconcileAccountPayload {
  actualBalance: number;
}

export interface ReconcileAccountAdjustment {
  id: string;
  accountId: string | null;
  transferToAccountId: string | null;
  forecastEventId: string | null;
  date: string;
  type: "adjustment";
  description: string;
  amount: number;
  deletedAt: string | null;
  createdAt: string;
}

export interface ReconcileAccountResponse {
  account: Account;
  adjustment: ReconcileAccountAdjustment | null;
  diff: number;
}

export interface CreateRecurringItemPayload {
  name: string;
  type: RecurringItemType;
  amount: number;
  recurrence?: Recurrence;
  interval?: number;
  dayOfMonth?: number | null;
  dayOfWeek?: number | null;
  startDate: string | null;
  endDate: string | null;
  dateShiftPolicy?: DateShiftPolicy;
  accountId?: string | null;
  transferToAccountId?: string | null;
  enabled: boolean;
  sortOrder: number;
}

export type UpdateRecurringItemPayload = CreateRecurringItemPayload;

export interface CreateCreditCardPayload {
  name: string;
  settlementDay?: number | null;
  closingDay?: number | null;
  dateShiftPolicy?: DateShiftPolicy;
  accountId: string;
  assumptionAmount?: number;
  assumptions?: Array<{ amount: number; startMonth: string | null; endMonth: string | null }>;
  sortOrder: number;
}

export type UpdateCreditCardPayload = CreateCreditCardPayload;

export interface CreditCardAssumptionSuggestionResponse {
  creditCardId: string;
  method: "average";
  months: number;
  sampleCount: number;
  sourceYearMonths: string[];
  suggestedAmount: number | null;
}

export interface CreateSubscriptionPayload {
  name: string;
  amount: number;
  currencyCode?: SupportedCurrencyCode;
  exchangeRateToJpy?: number;
  recurrence?: Recurrence;
  interval?: number;
  startDate: string;
  dayOfMonth?: number | null;
  dayOfWeek?: number | null;
  endDate?: string | null;
  paymentSource?: string | null;
}

export type UpdateSubscriptionPayload = CreateSubscriptionPayload;

export interface CreateSalaryRecordPayload {
  paidOn: string;
  kind?: SalaryRecordKind;
  name?: string | null;
  grossAmount: number;
  baseSalary?: number;
  fixedOvertimeAllowance?: number;
  overtimeAllowance?: number;
  commutingAllowance?: number;
  employeeStockIncentivePaid?: number;
  holidayWorkAllowance?: number;
  onCallAllowance?: number;
  remoteWorkAllowance?: number;
  selectBenefitPayment?: number;
  otherEarnings?: number;
  healthInsurance?: number;
  pensionInsurance?: number;
  employmentInsurance?: number;
  childcareSupportLevy?: number;
  incomeTax?: number;
  residentTax?: number;
  yearEndTaxAdjustment?: number;
  employeeStockContribution?: number;
  employeeStockIncentive?: number;
  dcMatchingContribution?: number;
  otherDeductions?: number;
}

export type UpdateSalaryRecordPayload = Partial<CreateSalaryRecordPayload>;

export interface CreateDonationPayload {
  recipient: string;
  amount: number;
  memo?: string | null;
  donatedOn: string;
}

export type UpdateDonationPayload = Partial<CreateDonationPayload>;

export interface FurusatoSimulationInputPayload {
  year: number;
  expectedBonusGross: number;
  otherIncome: number;
  otherDeductions: number;
}

export interface FurusatoSimulationResponse {
  year: number;
  input: Omit<FurusatoSimulationInputPayload, "year">;
  projection: {
    salaryActualGross: number;
    extrapolatedGross: number;
    expectedGrossIncome: number;
    socialInsurance: number;
    employmentIncome: number;
    totalIncome: number;
    taxableIncomeNational: number;
    taxableIncomeResident: number;
    marginalTaxRate: number;
  };
  limit: number;
  donations: {
    total: number;
    remaining: number;
  };
  deduction: {
    incomeTax: number;
    residentBasic: number;
    residentSpecial: number;
    selfBurden: number;
  };
}

export interface BillingUpdatePayload {
  settlementDate?: string;
  items: {
    creditCardId: string;
    amount: number;
  }[];
}

export interface CreateLoanPayload {
  name: string;
  totalAmount: number;
  startDate: string;
  paymentCount: number;
  dateShiftPolicy?: DateShiftPolicy;
  paymentMethod?: LoanPaymentMethod;
  accountId: string | null;
}

export type UpdateLoanPayload = CreateLoanPayload;

export interface TransactionsResponse {
  items: Transaction[];
  page: number;
  limit: number;
  total: number;
}

export interface BalanceHistoryPoint {
  date: string;
  balance: number;
  balanceJpy: number;
  currencyCode: SupportedCurrencyCode;
  description: string;
}

export interface BalanceHistoryResponse {
  /** Number of days per bucket; endpoints are exact closing balances. */
  bucketDays?: number;
  points: BalanceHistoryPoint[];
}


export interface AuthStatus {
  configured: boolean;
  authenticated: boolean;
}

export interface ApiTokenSummary {
  id: string;
  name: string;
  readOnly: boolean;
  lastUsedAt: string | null;
  createdAt: string;
}

export interface CreatedApiToken extends ApiTokenSummary {
  token: string;
}

export interface AuthSessionSummary {
  id: string;
  issuer: string;
  subject: string;
  userAgent: string | null;
  expiresAt: string;
  maxExpiresAt: string;
  lastUsedAt: string;
  createdAt: string;
}

export interface DataExportAccount {
  id: string;
  name: string;
  balance: number;
  balanceOffset: number;
  lastReconciledAt: string | null;
  currencyCode: string;
  exchangeRateToJpy: number;
  exchangeRateUpdatedAt: string;
  sortOrder: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportRecurringItem {
  id: string;
  name: string;
  type: RecurringItemType;
  amount: number;
  amountChanges?: DataExportRecurringItemAmountChange[];
  recurrence: Recurrence;
  interval: number;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  accountId: string | null;
  transferToAccountId: string | null;
  enabled: boolean;
  startDate: string | null;
  endDate: string | null;
  dateShiftPolicy: DateShiftPolicy;
  sortOrder: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportRecurringItemAmountChange {
  id: string;
  recurringItemId: string;
  effectiveFrom: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportCreditCard {
  id: string;
  name: string;
  settlementDay: number | null;
  closingDay: number | null;
  accountId: string | null;
  assumptionAmount: number;
  assumptions: Array<{ amount: number; startMonth: string | null; endMonth: string | null }>;
  dateShiftPolicy: DateShiftPolicy;
  sortOrder: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportCreditCardItem {
  id: string;
  billingId: string;
  creditCardId: string;
  amount: number;
  updatedAt: string;
}

export interface DataExportCreditCardBilling {
  id: string;
  yearMonth: string;
  settlementDate: string | null;
  createdAt: string;
  updatedAt: string;
  items: DataExportCreditCardItem[];
}

export interface DataExportCreditCardGoalAmount {
  id: string;
  goalId: string;
  status: CardAmountStatus;
  amount: number;
  asOf: string;
  confirmedOn: string | null;
  memo: string | null;
  createdAt: string;
}

export interface DataExportCreditCardGoal {
  id: string;
  creditCardId: string;
  kind: CardGoalKind;
  name: string;
  periodStart: string;
  periodEnd: string;
  entryStatus: CardGoalEntryStatus;
  entryDeadline: string | null;
  tierMode: CardGoalTierMode;
  tiers: CardGoalTier[];
  stepAmount: number | null;
  stepMaxCount: number | null;
  stepReward: string | null;
  conditionNote: string | null;
  sortOrder: number;
  amounts: DataExportCreditCardGoalAmount[];
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportCreditCardMonthlyUsage {
  id: string;
  creditCardId: string;
  yearMonth: string;
  status: CardAmountStatus;
  amount: number;
  asOf: string;
  confirmedOn: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportSubscription {
  id: string;
  name: string;
  amount: number;
  amountChanges?: DataExportSubscriptionAmountChange[];
  currencyCode: string;
  exchangeRateToJpy: number;
  exchangeRateUpdatedAt: string;
  recurrence: Recurrence;
  interval: number;
  startDate: string;
  dayOfMonth: number | null;
  dayOfWeek: number | null;
  endDate: string | null;
  paymentSource: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportSubscriptionAmountChange {
  id: string;
  subscriptionId: string;
  effectiveFrom: string;
  amount: number;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportSalaryRecord {
  id: string;
  paidOn: string;
  kind: SalaryRecordKind;
  name: string | null;
  grossAmount: number;
  baseSalary: number;
  fixedOvertimeAllowance: number;
  overtimeAllowance: number;
  commutingAllowance: number;
  employeeStockIncentivePaid: number;
  holidayWorkAllowance: number;
  onCallAllowance: number;
  remoteWorkAllowance: number;
  selectBenefitPayment: number;
  otherEarnings: number;
  healthInsurance: number;
  pensionInsurance: number;
  employmentInsurance: number;
  childcareSupportLevy: number;
  incomeTax: number;
  residentTax: number;
  yearEndTaxAdjustment: number;
  employeeStockContribution: number;
  employeeStockIncentive: number;
  dcMatchingContribution: number;
  otherDeductions: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportDonation {
  id: string;
  recipient: string;
  amount: number;
  memo: string | null;
  donatedOn: string;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportFurusatoSimulationInput {
  id: string;
  year: number;
  expectedBonusGross: number;
  otherIncome: number;
  otherDeductions: number;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportLoan {
  id: string;
  name: string;
  totalAmount: number;
  startDate: string;
  paymentCount: number;
  dateShiftPolicy: DateShiftPolicy;
  paymentMethod: LoanPaymentMethod;
  accountId: string | null;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportTransaction {
  id: string;
  accountId: string | null;
  transferToAccountId: string | null;
  forecastEventId: string | null;
  date: string;
  type: TransactionType;
  description: string;
  amount: number;
  deletedAt: string | null;
  createdAt: string;
}

export interface DataExportPerson {
  id: string;
  name: string;
  memo: string | null;
  sortOrder: number;
  deletedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportTransactionSplit {
  id: string;
  date: string;
  description: string;
  memo: string | null;
  amount: number;
  method: SplitMethod;
  ownRatio: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface DataExportSplitShare {
  id: string;
  splitId: string;
  personId: string;
  ratio: number | null;
  amount: number;
}

export interface DataExportSettlement {
  id: string;
  kind: SettlementKind;
  personId: string;
  transactionId: string | null;
  date: string;
  note: string | null;
  createdAt: string;
}

export interface DataExportSettlementAllocation {
  id: string;
  settlementId: string;
  shareId: string;
  amount: number;
}

export interface DataExportSetting {
  key: string;
  value: string;
  updatedAt: string;
}

export interface DataExportPayloadData {
  accounts: DataExportAccount[];
  recurringItems: DataExportRecurringItem[];
  creditCards: DataExportCreditCard[];
  creditCardBillings: DataExportCreditCardBilling[];
  creditCardGoals: DataExportCreditCardGoal[];
  creditCardMonthlyUsages: DataExportCreditCardMonthlyUsage[];
  subscriptions: DataExportSubscription[];
  salaryRecords: DataExportSalaryRecord[];
  donations: DataExportDonation[];
  furusatoSimulationInputs: DataExportFurusatoSimulationInput[];
  loans: DataExportLoan[];
  transactions: DataExportTransaction[];
  people: DataExportPerson[];
  transactionSplits: DataExportTransactionSplit[];
  splitShares: DataExportSplitShare[];
  settlements: DataExportSettlement[];
  settlementAllocations: DataExportSettlementAllocation[];
  settings: DataExportSetting[];
}

export interface DataExportResponse {
  formatVersion: 1;
  exportedAt: string;
  data: DataExportPayloadData;
}

export interface DataImportPayload {
  formatVersion: 1;
  mode: "replace";
  data: DataExportPayloadData;
}

export interface DataImportCounts {
  accounts: number;
  recurringItems: number;
  creditCards: number;
  creditCardBillings: number;
  creditCardItems: number;
  creditCardGoals: number;
  creditCardGoalAmounts: number;
  creditCardMonthlyUsages: number;
  subscriptions: number;
  salaryRecords: number;
  donations: number;
  furusatoSimulationInputs: number;
  loans: number;
  transactions: number;
  people: number;
  transactionSplits: number;
  splitShares: number;
  settlements: number;
  settlementAllocations: number;
  settings: number;
}

export interface DataImportResponse {
  counts: DataImportCounts;
}

export type EditableTransactionType = Exclude<TransactionType, "adjustment">;

export interface CreateTransactionPayload {
  accountId?: string | null;
  transferToAccountId?: string | null;
  date: string;
  type: EditableTransactionType;
  description: string;
  amount: number;
}

export type UpdateTransactionPayload = CreateTransactionPayload;

export interface CreatePersonPayload {
  name: string;
  memo?: string | null;
  sortOrder?: number;
}

export type UpdatePersonPayload = CreatePersonPayload;

export type PeopleResponse = Array<Person>;

export interface SplitShareItem extends SplitShare {
  personName: string;
  splitDescription: string;
  splitDate: string;
  settledAmount: number;
  remainingAmount: number;
  status: Exclude<SplitStatus, "none">;
}

export interface SplitResponse {
  split: TransactionSplit;
  shares: SplitShareItem[];
}

export interface SplitListItem extends TransactionSplit {
  ownShare: number;
  status: Exclude<SplitStatus, "none">;
  shares: SplitShareItem[];
}

export type SplitsResponse = SplitListItem[];

export interface SplitSharePayloadItem {
  personId: string;
  ratio?: number | null;
  amount?: number;
}

export interface CreateSplitPayload {
  date: string;
  description: string;
  memo?: string | null;
  amount: number;
  method: SplitMethod;
  ownRatio?: number | null;
  shares: SplitSharePayloadItem[];
}

export type UpdateSplitPayload = CreateSplitPayload;

export interface SettlementListItem extends Settlement {
  personName: string;
  transactionDescription: string | null;
  allocations: SettlementAllocation[];
}

export interface CreateSettlementPayload {
  kind: SettlementKind;
  personId: string;
  transactionId?: string | null;
  date?: string;
  note?: string | null;
  allocations: Array<{ shareId: string; amount: number }>;
}

export type SettlementsResponse = SettlementListItem[];

export interface PersonSummaryResponse {
  person: Person;
  outstandingAmount: Partial<Record<SupportedCurrencyCode, number>>;
  shares: SplitShareItem[];
  settlements: SettlementListItem[];
}

export type AccountsResponse = Array<Account>;
export type RecurringItemsResponse = Array<RecurringItem>;
export type CreditCardsResponse = Array<CreditCard>;
export type SubscriptionsResponse = Array<Subscription>;

export interface SubscriptionMonthlyResponse {
  items: Array<{ subscription: Subscription; date: string; amount: number }>;
  total: number;
}
export type SalaryRecordsResponse = Array<SalaryRecord>;
export type DonationsResponse = Array<Donation>;
export type LoansResponse = Array<Loan>;
export type BillingResponse = BillingMonth;

export interface AccountForecast {
  accountId: string;
  accountName: string;
  currentBalance: number;
  currentBalanceJpy: number;
  currencyCode: SupportedCurrencyCode;
  exchangeRateToJpy: number;
  events: ForecastEvent[];
  minBalance: number;
  minBalanceJpy: number;
  minBalanceDate: string;
  /** First real-balance shortfall, independent of the disposable balance series. */
  firstRealNegativeDate?: string | null;
  warningLevel: "none" | "yellow" | "red";
}

export type CardGoalTierState = "achieved" | "projected" | "pending";
export type CardGoalPeriodPhase = "upcoming" | "active" | "ended";
export type CardGoalEntryState = "not_required" | "entered" | "unknown" | "entry_required" | "entry_expired";
export type CardGoalOverallState =
  | "unrecorded"
  | "in_progress"
  | "final_projected"
  | "complete"
  | "within"
  | "over_projected"
  | "over";

export interface CardGoalAmountSnapshot {
  amount: number;
  asOf: string;
  confirmedOn: string | null;
}

export interface CardGoalThresholdProgress extends CardGoalTier {
  state: CardGoalTierState;
}

export interface CardGoalNextThreshold extends CardGoalTier {
  remaining: number;
}

export interface CardGoalProgress {
  referenceDate: string;
  amountCutoff: string | null;
  provisional: CardGoalAmountSnapshot | null;
  confirmed: CardGoalAmountSnapshot | null;
  baseAmount: number | null;
  baseStatus: CardAmountStatus | null;
  phase: CardGoalPeriodPhase;
  entry: CardGoalEntryState;
  state: CardGoalOverallState;
  thresholds: CardGoalThresholdProgress[];
  thresholdsComplete: boolean;
  stepSummary: { stepAmount: number; reward: string; confirmedCount: number; projectedCount: number; maxCount: number | null } | null;
  nextThreshold: CardGoalNextThreshold | null;
  confirmedNextThreshold: CardGoalNextThreshold | null;
  finalThreshold: number | null;
  budgetLimit: number | null;
  budgetRemaining: number | null;
}

export interface CardGoalWithProgress extends CardGoal {
  creditCardName: string;
  progress: CardGoalProgress;
}

export type CardGoalsResponse = CardGoalWithProgress[];

export interface CardGoalPayload {
  creditCardId: string;
  kind: CardGoalKind;
  name: string;
  periodStart: string;
  periodEnd: string;
  entryStatus: CardGoalEntryStatus;
  entryDeadline: string | null;
  tierMode: CardGoalTierMode;
  tiers: CardGoalTier[];
  stepAmount: number | null;
  stepMaxCount: number | null;
  stepReward: string | null;
  conditionNote: string | null;
  sortOrder: number;
}

export interface CardGoalAmountPayload {
  status: CardAmountStatus;
  amount: number;
  asOf: string;
  confirmedOn?: string | null;
  memo?: string | null;
}

export interface CardPaymentSimulationPayload {
  amount: number;
  date?: string;
  creditCardIds?: string[];
}

export type CardPaymentSimulationSkipReason = "outside_period" | "entry_expired";

export interface CardPaymentSimulationGoal {
  goalId: string;
  goalName: string;
  kind: CardGoalKind;
  applicable: boolean;
  skipReason: CardPaymentSimulationSkipReason | null;
  entry: CardGoalEntryState;
  baseAmount: number;
  baseUnrecorded: boolean;
  afterAmount: number;
  newlyReached: CardGoalTier[];
  newlyReachedStepRange: { firstThreshold: number; lastThreshold: number; stepAmount: number; count: number; reward: string } | null;
  nextThreshold: CardGoalNextThreshold | null;
  noFurtherBenefit: boolean;
  budgetLimit: number | null;
  budgetRemainingAfter: number | null;
  budgetExceededAfter: boolean;
}

export interface CardPaymentSimulationCard {
  creditCardId: string;
  creditCardName: string;
  goals: CardPaymentSimulationGoal[];
}

export interface CardPaymentSimulationResponse {
  amount: number;
  date: string;
  note: string;
  cards: CardPaymentSimulationCard[];
}

export interface CardMonthlyUsageSummary {
  displayed: CardMonthlyUsage | null;
  provisional: CardMonthlyUsage | null;
  confirmed: CardMonthlyUsage | null;
}

export interface CardMonthlyReviewGoal {
  goalId: string;
  goalName: string;
  kind: CardGoalKind;
  periodStart: string;
  periodEnd: string;
  progress: CardGoalProgress;
}

export interface CardMonthlyReviewCard {
  creditCardId: string;
  creditCardName: string;
  usage: CardMonthlyUsageSummary;
  goals: CardMonthlyReviewGoal[];
}

export interface CardMonthlyReviewResponse {
  yearMonth: string;
  monthEnd: string;
  cards: CardMonthlyReviewCard[];
}

export interface CardMonthlyUsagePayload {
  amount: number;
  asOf: string;
  confirmedOn?: string | null;
}

export interface CardMonthlyUsageSaveResponse {
  usage: CardMonthlyUsage;
  applied: boolean;
}

export type CardMonthlyUsagesResponse = CardMonthlyUsage[];
