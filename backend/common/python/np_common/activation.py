"""Cold-night activation rule: a coordinator's choice holds for a while against the hourly weather check."""


def decide_activation(min_temp, threshold, currently_active, override_until, now):
    """Return (active, held). held is True while a coordinator override is in force."""
    if override_until and now < float(override_until):
        return bool(currently_active), True
    return min_temp < threshold, False
