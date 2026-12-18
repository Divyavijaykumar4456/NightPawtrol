"""Scheduled simulation tick: move simulated patrols toward their assigned case."""
from np_common.simulation import move_simulated_patrols


def handler(event, context):
    return move_simulated_patrols()
