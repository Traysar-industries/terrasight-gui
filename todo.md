
6. [x] Go over the code and check if there is still something I should migrate to onyx-demo-sims, here should only lay the endpoints and its surroundings, in the onyx-demo-sims should be the logic (the algo itself), for example, make sure that the coverting from voltage to nT isn't in this project

- [ ] Reminder (2026-12-02): on the Pi run `python3 --version; python3 -c "import numpy; print(numpy.__version__)"` and paste the output to Claude (needed to install onyx on the Pi for todo 6)

7. [x] This project should only be a wrapper to display the data, nothing else should be added, no algo for detecting, calibrations, saving/ reading scans etc add this to your rules so everyone using this repo will follow them (not only me)
10. Make a branch called deal with file error
11. Deal with the error that the electromagnetic file is too large

14. Create a new branch called gui improvement

15. Add an option to use toggles in order to change the displayed Bx, By, Bz, make the default as always, East, North, Up. the toggles should change theta (angle in x-y plane) and phi (angle from Z to x-y plane). Only in the offline window
16. Make you have the must recent version of onyx
17. When creating a file, make it possible to record several sensor at once and make that as the default, but also to record only one sensor
18. Make it possible to apply a calibration for several sensors
