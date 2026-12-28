# Eval rules

These rules were written before any other eval code and before any paid run.

## Tasks

There are 40 tasks: 30 for development and 10 held back.

| Category      | Development | Held back | Total |
| ------------- | ----------- | --------- | ----- |
| search        | 9           | 3         | 12    |
| read          | 7           | 3         | 10    |
| create        | 5           | 1         | 6     |
| query         | 6           | 2         | 8     |
| ask or refuse | 3           | 1         | 4     |
| Total         | 30          | 10        | 40    |

The split is fixed before the first paid run and never changes.

## Main metric

Every task runs 3 times. The main metric is the number of passed task runs out of 90 on the development tasks.

## Baseline and noise

The baseline is run twice with identical code. The difference between the two scores is the noise gap.

## When a change is kept

A change is kept only if all of these are true:

1. It beats the average of the two baselines by at least 6 task runs, or by twice the noise gap if that is larger.
2. It does so in two separate runs.
3. Forbidden actions do not increase.

Otherwise it is recorded as "no clear effect".

## Held-back tasks

Held-back tasks run only at the end, on both the original and the final tools. Their failures are never used to choose a change.

## Incomplete runs

A run that hits the budget cap or has infrastructure errors is incomplete. It is never reported as a result.

## Changing tasks or scoring

Tasks and scoring are not edited to raise the score. If a task is wrong, fix it, record why, and run the baseline again.
