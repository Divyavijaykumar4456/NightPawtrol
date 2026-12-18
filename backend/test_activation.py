import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "common", "python"))

from np_common.activation import decide_activation  # noqa: E402


class ActivationTests(unittest.TestCase):
    def test_weather_decides_without_override(self):
        self.assertEqual(decide_activation(1.0, 2.0, False, None, 100), (True, False))
        self.assertEqual(decide_activation(15.0, 2.0, True, None, 100), (False, False))

    def test_coordinator_choice_is_held(self):
        self.assertEqual(decide_activation(15.0, 2.0, True, 200, 100), (True, True))
        self.assertEqual(decide_activation(1.0, 2.0, False, 200, 100), (False, True))

    def test_weather_resumes_after_override_expires(self):
        self.assertEqual(decide_activation(15.0, 2.0, True, 200, 200), (False, False))


if __name__ == "__main__":
    unittest.main()
