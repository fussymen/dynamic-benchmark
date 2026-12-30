"""Descriptive intervals and exploratory paired inference for fixed targets."""

import math
import random
from collections import Counter
from itertools import combinations

SEED = 202612
RESAMPLES = 4000
SWAPS = 9999


def percent(k, n):
    return 100 * k / n if n else None


def wilson(k, n):
    """Nominal 95% binomial limits in percent, without continuity correction."""
    if not n:
        return None
    z = 1.959963984540054
    center = (k + z * z / 2) / (n + z * z)
    half = z * math.sqrt(k * (1 - k / n) + z * z / 4) / (n + z * z)
    return [0 if k == 0 else 100 * (center - half), 100 if k == n else 100 * (center + half)]


def mcnemar(b, c):
    """Two-sided exact binomial test, nominal when pairs can be dependent."""
    n = b + c
    end = min(b, c)
    if abs(b - c) <= 1:
        return 1.0
    # Sum the smaller tail from the largest term. Ratios avoid enormous factorials.
    term = math.comb(n, end) / (1 << n)
    if term == 0:
        return None  # Never display a probability rounded down to zero.
    terms = [term]
    for i in range(end, 0, -1):
        term *= i / (n - i + 1)
        if not term:
            break
        terms.append(term)
    return min(1.0, 2 * math.fsum(terms))


def holm(values):
    """Preserve the whole planned family, including unavailable contrasts."""
    adjusted = [None] * len(values)
    indices = sorted((i for i, p in enumerate(values) if p is not None), key=values.__getitem__)
    prior = 0
    for position, i in enumerate(indices):
        prior = max(prior, min(1.0, (len(values) - position) * values[i]))
        adjusted[i] = prior
    return adjusted


def swap_test(nets):
    """Exchange form labels together for all matched pairs in each intent."""
    if len(nets) < 2:
        return None, None
    observed = abs(sum(nets))
    if not observed:
        return 1.0, "exact"
    steps = [abs(x) for x in nets if x]
    if len(steps) <= 1024 and len(steps) * sum(steps) <= 2_000_000:
        distribution = {0: 1}
        for value in steps:
            updated = Counter()
            for total, count in distribution.items():
                updated[total + value] += count
                updated[total - value] += count
            distribution = updated
        tail = sum(count for total, count in distribution.items() if abs(total) >= observed)
        return tail / (1 << len(steps)), "exact"
    rng = random.Random(SEED)
    extreme = 0
    for _ in range(SWAPS):
        total = sum(x if rng.getrandbits(1) else -x for x in steps)
        extreme += abs(total) >= observed
    return (extreme + 1) / (SWAPS + 1), "monte_carlo"


def bootstrap(clusters):
    """Ratio of sums with replacement by intent. Keep each model and item together."""
    n = len(clusters)
    if n < 2:
        return None
    net, count = clusters[0]
    if all(d * count == net * m for d, m in clusters):
        return None
    rng = random.Random(SEED)
    draws = []
    for _ in range(RESAMPLES):
        top = bottom = 0
        for delta, size in rng.choices(clusters, k=n):
            top += delta
            bottom += size
        draws.append(percent(top, bottom))
    draws.sort()
    # Nearest-rank percentile endpoints.
    return [draws[math.ceil(q * RESAMPLES) - 1] for q in (0.025, 0.975)]


def kendall(left, right):
    """Kendall tau-b on model counts with equal denominators."""
    comparable_left = comparable_right = net = 0
    for i, j in combinations(range(len(left)), 2):
        a = left[i] - left[j]
        b = right[i] - right[j]
        comparable_left += bool(a)
        comparable_right += bool(b)
        net += (a * b > 0) - (a * b < 0)
    denominator = math.sqrt(comparable_left * comparable_right)
    return net / denominator if denominator else None


def ranking(items, models, outcomes, reference, form):
    """Compare model order on the same items, dropping an entire intent at once."""
    totals = [0] * (2 * len(models))
    clusters = {}
    complete = 0
    for item, intent in items.items():
        values = [
            outcomes[item, model, f]["positive"] for f in (reference, form) for model in models
        ]
        if None in values:
            continue
        complete += 1
        cluster = clusters.setdefault(intent, [0] * len(values))
        for i, value in enumerate(values):
            cluster[i] += value
            totals[i] += value

    def tau(scores):
        return kendall(scores[: len(models)], scores[len(models) :])

    coefficient = tau(totals) if len(clusters) >= 2 else None
    estimates = []
    if coefficient is not None and len(clusters) > 2:
        for group in clusters.values():
            value = tau([a - b for a, b in zip(totals, group)])
            if value is not None:
                estimates.append(value)
    return {
        "models": len(models),
        "complete_items": complete,
        "complete_intents": len(clusters),
        "tau_b": coefficient,
        "leave_one_defined": len(estimates),
        "leave_one_range": [min(estimates), max(estimates)] if estimates else None,
    }
