# Changelog

## Unreleased

### Breaking

- **The one setup file for several tools is gone**, and the setting `one_setup_file` with it. Each tool has its own setup file and its own stack in AWS. A settings file that still names the setting loads as before, and it does nothing.
  For tool makers: the console no longer calls `POST /v1/setup/page/part`, and sends no `joint`.
- **For tool makers: the setup step kind `aws-signin` is gone**, with the console's pages that signed in to AWS with a code, picked the account and handed the tool credentials. A manifest that
  still lists the kind is refused, as with any unknown kind; Operate > Services says why. Use `aws-connect` or a page of the tool's own (`docs/tool-steps.md`). The help topics `find`,
  `enable`, `noaws`, `separate`, `allow`, `expired` and `noacct`, the actions `new-account`, `find-account`, `make` and `reopen`, and `reopen` in the list of steps went with it.
- **The page "Next stop: AWS" and AWS's filled-in link are gone from Connect AWS**, and with them the form where the setup file made a new AWS account. You download the setup file and upload it on AWS's page. A new account
  still has its own pages. For tool makers: the console no longer calls `POST /v1/setup/connect/template`, sends no `new`, and uses only `upload` of the answer to `link`. S3's setting
  `connect_template_url` does nothing with this console. In the step `aws-connect`, the action `way` and the parts `way`, `can_link`, `link`, `account_name`, `email`, `new_ready` and `by_hand` went with it.
- **`tidewater-console update` is gone**, and with it the Update button and going back with Docker. A console installed with apt is updated by apt, as before; there `tidewater-console rollback` still says which line goes back.
- **Installing a tool with Docker is gone**: the Install button in the list of tools, Unplug, and the command `tidewater-console helper`. Tools are installed with apt, from the setup or with the line on the tool's page. A settings file that still names `helper_url` or `helper_token_file` loads as before; they do nothing. An `install` part in a list of tools is passed over.

### Added

- **A monthly budget without any tool.** Settings, Budget is there for every admin: type an amount and who gets the warnings, upload the file on AWS, and AWS sends an email at 50%, 80% and 100%. It is free, and Tidewater needs no permission for it.
  For tool makers: the console asks only Ledger for a budget (`POST /v1/setup/connect/budget`), no longer Amazon S3.
- **Report a bug.** In the menu under Settings, in the top bar on a phone, and on the card of a page that could not be shown. You write what went wrong, check the whole report, and send it from your own email. Tidewater sends nothing itself; it takes account
  numbers, email addresses, IP addresses and AWS resource names out of what you wrote.
- **A page that failed says so more clearly.** It keeps its title, and the card under it has Try again and Report a bug.
- **The menu can be made wider.** Drag its edge, or use the arrow keys on it; a double click brings the normal width back. Each browser keeps its own width.
- **Tidewater can manage some or all of the S3 buckets you already have.** Settings, Amazon S3 has two new cards: "Buckets you already have", with a list to search and tick, one form for all of them, a check before anything changes and the result for
  each bucket; a table "Buckets to know about", with the result and from Settings, that says why a bucket isn't managed or doesn't follow the naming rule, with Download as CSV; and "Buckets made later outside Tidewater", where you choose them yourself or let Tidewater add the tags each night. It needs the Amazon S3 tool that comes with it.
- **A tool shows what you get before you install it.** Its page has pictures, every feature with the level it needs, and Install; after you remove the tool the same page says "Install it again". The words and pictures come from the tool's own package.
  Tools without such a page keep the one they had. A tool that isn't out yet has its page too, with "Coming" and no Install button, and the list shows no version for it. The name above its page and the browser tab say "Coming" too.
- **Settings, Updates says where the list of newest versions comes from**: apt.tidewater.tools, and that it can see your computer's internet address, like any website.
- **Home says when a new tool is ready to add**, once for each tool, with "See the tool" and "Dismiss". A tool that was there from the start has no such line.
- **Six more tools can be added and set up:** Amazon Athena, Amazon RDS, AWS Lambda and AWS Glue with View, Operate and Manage, and AWS CloudTrail and Amazon Bedrock with View. Athena asks which folders and query groups it may use; Lambda has a tick for the last error message.
- **The tool on this computer is called by its own name.** What is installed, removed, started or missing is "Tidewater for Amazon S3"; "Amazon S3" is
  AWS's own service. The same for every other tool; Ledger stays Ledger.

### Changed

- **What a tool sent and this console can’t show is said more shortly**, with the same words on every page: "One part of this page can’t be shown. An update may help: look under Settings > Updates." The search says more shortly what it does not cover.
- **The menu shows only installed tools.** The others are in "Tools you can add" on Home and on Operate > Services, and in the search. A tool that is off for now has those words under its name, so the name no longer breaks in the middle.
- **Settings, AWS connection is drawn anew.** It first shows what is connected: the account, the region, and each tool with what it may do and its stack. Turn off for now and Disconnect are on the tool's own tab, where its name leads. Under it is
  "Your AWS sign-in page", optional, with three short steps. What the first setup already knows is shown as saved, and the address can be removed.
- **"No one" in place of "nobody", and "unused" for things not used**, in every text of the console. Texts that sent you to "Operate > Services" now say "Operate in the menu", as the menu shows no "Services".
- **Home has no button "Choose a tool" at the top once a tool is set up.** You add tools from "Tools you can add" on the same page, which was called "Tidewater tools" there. "Check your choices" says "This installs Tidewater for Amazon S3 on this computer."
- **Amazon Athena can be added like Amazon S3.** You tick it, choose View or Operate, and for Operate write the folders it may read. Amazon RDS, AWS Lambda, AWS Glue, AWS CloudTrail and Amazon Bedrock are ready too, and can be added once their AWS permissions are agreed; until then the list shows only Glue and CloudTrail of them, as coming.
- **A tool can ask for a few answers with its level**, such as folders or a tick. They stand under the level, on "Check your choices", and in the setup file. A tool that needs this asks for `tidewater-console-tools (>= 6)`.
- **A tool's setup file is the one for the level you chose.** The console asks the tool for that level and refuses a file that allows more.
- **The first setup has a new look and order.** You choose how to sign in and the AWS account first, and AWS sign-in comes before the tools; you can put it off. The account's number, the region and the address of your AWS sign-in page are asked once. "Someone else manages AWS" is gone: whoever sets Tidewater up is an administrator of the AWS account.
- **The first setup, from the tools on, is new.** You tick each tool and choose its level on one page (View, Operate, Manage, on every tool), check everything once, and "Confirm and set up" starts the installation. Then comes one page for each tool, "Let Tidewater manage" it, with every step on AWS and what you should see there. A tool you add later asks only for its level.
- **Nine themes with corrected colours.** New are Dark (near-black) and Color-blind safe, which has a shape for each state; Tide dark is gone. Messages and labels are plain, with a coloured bar or dot, and text fields have a clearer edge.
- **A name you changed yourself can go back to the suggested one.** New bucket and New table bucket say "You chose this name. It no longer follows the project and environment." with the button "Use the suggested name".
- **Settings > Naming: S3 buckets and table buckets are one row**, as new table buckets start with the same name. S3's access points have a row of their own, without Edit; it shows once S3 says how it names them.
- **A new install starts with the list of tags**: Owner, Project and Environment (dev, qa, prod). So Other tags picks from Settings, Tags on every form from the first one. A console that is updated keeps what it has: a list stays
  as it is, and where there is none, the first change in Settings, Tags starts it, as before.
- **The roles for each tool are gone from the server too.** An admin sees every tab, page and task of every tool, and nobody else reaches a tool. A tool is always told "admin". The package now says
  `tidewater-console-tools (= 5)`: the versions of the tools that know only admins ask for it. **Update Ledger together with the console:** an older Ledger would show only its own things under Not in use.
- **`group_roles` in the settings file is for more groups of admins.** Any other role in it opens nothing, and the console's log names it at the start.
- **The console is only for admins, also when the settings file names the sign-in.** Before, everybody that sign-in service let in got into the console and saw an empty Home. Now they are told that this Tidewater is only for admins, and no
  sign-in is kept.
- **The sample signs you in as one made-up admin.** The box to pick another made-up person is gone: the console is for admins, so there was nobody else to be.
- **The console no longer sends an admin to somebody else.** Sentences such as "ask whoever runs the console", "tell the console team" and "it is not for your roles" are gone. They now say what to do, for example "Look under Settings > Updates".
  The pages and lines for somebody without a role are gone too, as nobody without the admin group gets in.
- **Each tool has its own setup file and its own stack in AWS**, in the first setup and when you add a tool later. The setup leads from one tool to the next and asks about the AWS account once. Adding, changing or disconnecting one tool never touches another tool's stack.
  A console whose tools already share the stack `tidewater` keeps it for those tools; Disconnect takes one tool out of it.
- **The first setup installs your tools while you are on AWS.** "Confirm on AWS" opens at once and says how far each tool is; the first tool's steps show as soon as it is installed. One that wasn't installed can be tried again
  or left out there.
- **The install shows one link, with the setup code inside.** Open it and you are at "Create the admin account", with nothing to type first. Opened without the link, that page starts with a box for the code. The code works as
  before: 60 minutes, once, 5 wrong tries. `sudo tidewater-console setup-code` shows a new link.
- **The setup code is printed under the link too**, with the address to open, for when the link doesn't work.
- **Sign in with AWS uses one AWS group, for admins.** They open the console with every tool and every setting. Somebody who isn't in it is told whom to ask. Roles for
  each tool are gone. A console set up with one group keeps Sign in with AWS off until the admin account sets it up again.
- **Settings, People shows the group for admins**: which AWS group it is, how many people are in it, and everyone who is. You can use another group.
  Before another group is for admins, you sign in once to check that you're in it, so you don't lock yourself out. Whoever loses access is signed out at once. The pages for roles are gone.
- **"Add or remove someone" is a page with the steps in AWS**, for the group you pick, with its name to copy.
- **Search finds "Add or remove someone"** in place of "Invite a person", which promised an email that Tidewater doesn't send.
- **Tidewater's tile on the AWS sign-in page opens the console.** It showed an error before.

### Added

- **Home shows the AWS account number once, under its title, with a Copy button**, as soon as a tool is connected, also while it is off for now. A tool's card shows a number only when an old connection is to another account.
- **The "?" beside a field can open a tool's own page of steps on AWS**, for the region picked on the form. Amazon S3 does so for its high-speed buckets. Ledger's own pages of steps open from its screens too. A question with
  cards can have a heading. Plug-in guide: "A calmer form", "Steps on AWS" and "A question with cards".
- **Disconnect says what it deletes from this computer**, for a tool that also deletes what it read from AWS: before, in the question, and after, with "Try again" when some of it is still there. Nothing in AWS is ever deleted.
- **Amazon S3's stack in AWS is named `tidewater-s3`**, as EC2's and Redshift's have their tool's name. A computer that is connected already keeps its stack, `tidewater`, and the pages name the one it has.
- **The tool for costs is called Ledger**, "Tidewater Ledger" in public texts, and the console can install it: package `tidewater-ledger`, id `ledger`. Where an early try of it was installed, the page that says Ledger is
  connected also says to delete that try's stack in AWS.
- **A card with a chart can go without its big number**, where that number already stands elsewhere on the page. The sample's Energy tab shows it. Plug-in guide: "Dashboard board", `hero`.
- **A tool's form can be calmer**: the answer that is missing comes first, what is already set stands in short rows with Change, and every message says how to fix the answer, with one box at the top that leads to each. A tool
  turns it on for a form; all other forms are as before. A closed row can say its answers in the tool's own words, and tags have one button, "Add a tag". A row that needs an answer can say so in the tool's own words, and a field can be marked "Required then". The sample's Fans tab shows it. Plug-in guide: "A calmer form".
- **Help beside a field, and a calmer plan**: on such a form a round "?" opens the steps in a card, and the plan says first what is good to know, with everything chosen and the technical details in two closed rows. Back opens
  the form as it was. Other plans are as before. Plug-in guide: "A calmer form" and "A calmer plan".
- **"Why is it slow today?" opens from Needs you and from the search.** A thing under Needs you, and a task in the search, may lead straight to that page of Redshift, for whoever sees its Queries tab. Plug-in guide: "Why is it slow".
- **A tool's Overview starts with what needs you**, with the tools' next versions: the same rows as on Home, with only that tool's things, the most serious first. "Not now" there hides a thing on Home too, and the other way
  round. With nothing waiting one green line says so. While a tool does not answer, a card says since when, over the old numbers. In Costs a month over its budget is the first row, then the four numbers.
  The sample's Lamps shows it. Plug-in guide: "Needs you first".
- **Search finds tasks and settings by everyday words.** Press Ctrl K and type "bill" or "dark": tasks, settings, pages and names each have their own group. A setting shows its value now, and opening it takes you to that setting. Before you type, the box shows what
  you opened lately and common tasks. You see only what you may open, and what you type stays in your browser. On a phone there is a Close button. Plug-in guide: "Search".
- **The first setup asks which tools you want, then turns them on one at a time**, in three short pages each: what Tidewater may do, the region, and what to do on AWS. Amazon S3, Amazon EC2 and Amazon Redshift are
  offered when they are installed. If another AWS account connects than the one you entered, nothing is connected, and the page says which account it was. You can skip, or stop after any tool and carry on later. Settings,
  Disconnect and connecting again work as before. Plug-in guide: "The tools part of the first setup".
- **Costs: the buckets that grew, and what pausing a warehouse would save**, with the next versions of Costs, S3 and Redshift. On What changed, "See the buckets" opens them inside the row of Amazon S3, with what is behind
  each, for 30 or 90 days, with search, buttons and pages. On Savings a warehouse shows what a pause would save and leads to its hours in Redshift. Home says "AWS expects" only when AWS said so.
  The sample's Costs shows both. Plug-in guide: "What S3 and Redshift worked out".
- **Redshift: the busy and empty hours of a usual week**, on the Queries tab, with Redshift's next version. A grid of the week by hour, with where queries waited and when loads ran; press an hour for its last four weeks, or see
  every hour of the last 92 days with search and pages. "Pick pause times" leads to the pause question, or to Settings with the hours filled in; nothing is saved before you press Save. It works with the keyboard and on a phone. The
  sample's Redshift shows it. Plug-in guide: "Busy and empty hours in a usual week".
- **Glue: the day's runs as a timeline**, at the top of All runs, with Glue's next version: a bar for each run, a line for now, the steps under a chain, and yesterday, today or tomorrow, as a
  whole day, 6 hours or 2 hours. Each row says the same in words. The day and the round buttons stay in the address. Any tool can send it. Plug-in guide: "Runs on a line of time".
- **Home shows problems first.** Needs you is the first card: one row for each thing, the most serious first, with a button that says what it does and opens the rest in a pop-up card. "Not now" hides a
  thing until tomorrow, with Undo. A security update, a month likely over budget and a tool that is not answering stand there too, and the menu, the header, Home and the Weekly summary all count the same.
  A thing may also lead straight to a page of its tool, as most of Bedrock's do with its next version. What the console cannot read is named in its log.
  The tools' cards stand three beside each other, each with its own icon, also in the menu; the large first card is gone. A Home you changed keeps its order. Plug-in guide: "A row in Needs you".
- **Weekly summary**, opened from a new card on Home: what still needs somebody, what broke and works again, what cost more and who changed what in the last 7 days, across the tools you may open, with a
  list behind each. With their next versions EC2, Bedrock, Redshift and S3 say what broke there, CloudTrail counts people and programs apart, Catalog says which descriptions, owners, marks, words and columns changed, and what needs somebody says since when. What a tool does not keep for a week reads "Not known" or "At least", never 0. It only shows, and Costs asks AWS nothing for it. Plug-in guide: "The Weekly summary".
- **Redshift, why is it slow today: what you turned on stays there with Undo**, also when nothing is slow, nobody used the warehouse or it is paused, with Redshift's next version. While AWS
  cannot be read, Undo is grey and the line says why. The sample's Redshift shows it.
- **Catalog: My list is the first card of Start here**, with the first three tables that changed, and no tab of its own any more. "See all" opens the whole list; its old address still works.
- **Redshift's Overview says when it is slow**, with Redshift's next version: one line with what it is and since when, and the button "Why is it slow today?", which opens that page. Somebody
  without the Queries tab gets the line and no button. In every tool's coloured boxes the button now stands at the right, and under the words on a phone. The sample's Redshift shows it.
- **Glue: what was changed outside Tidewater is a line on Databases and tables**, no longer a view of its own, with Glue's next version. The line is there only when something was changed or
  the check did not finish; on a good day it is one small sentence under the tables. Any tool can send a small sentence with a link, and a blue box for news. Plug-in guide: "Long lists".
- **Glue's new pages as drawn**, with Glue's next version: what differs between a table and its files stands in three columns, "Changed outside Tidewater" under the list of tables, and
  "Columns not checked" is grey, no longer green. Any tool can send these. Plug-in guide: "Views under a tab".
- **Delete a bucket at another storage provider**, with those tools' next versions: when a tool wants the bucket's name before it makes a plan, the card
  now has a box for it, with the tool's own sentence. In the sample copy, Remove on a stopped fan shows it.
- **Costs, Overview: the box Not in use** shows the same sum and words as Savings and leads there, also when a list is old or nothing has looked yet, with Costs' next version. Home counts the same things.
- **Catalog, a collection**: "I am responsible for it" is left out while names are off, with Catalog's next version.
- **Costs, Savings: "Try again"** beside a tool's old list asks the tools once more, for an editor or admin of Costs.
- **Small things for every tool**: a page that is refused may name others you can open; a question drawn as cards shows its help line; a plan that needs a name typed always has the box for it.
- **Download as CSV on more lists**: EC2's hidden costs, on a card of their own under Costs with search and pages, and any list of a tool that hands out a file, as Glue's
  runs and Bedrock's lists do with those tools' next versions. For CloudTrail's changes the words under the button say which days the file holds, for its risky changes which side. The
  sample tool shows it on Energy. Plug-in guide: "A list on a card of its own".
- **Tell me**: a short message by email, Slack or Teams when something new needs you, also while no page is open. Off until an admin sets it up under Settings, Tell me, and a test went out. You pick what is
  worth a message, how often and the quiet hours; it says counts and tool names only, unless you pick more. The password or the channel's address stays on this computer and is not shown again. If its settings file is ever damaged, the page and Home say that it went off, and what to do. The page names the tools that read AWS while it is on, how often, and what EC2's check may cost. It works with
  the tools' next versions. The sample copy shows it on made-up data and sends nothing. Plug-in guide: "Tell me".
- **Start here and My list in the Catalog.** The Catalog opens with collections: small sets of tables with a short text, for somebody new. Editors of Catalog make and change them; everybody reads them.
  ☆ Save beside any table puts it on your own list, which shows what changed in your tables in the last 7 days. It works with Catalog's next version; an older Catalog opens with the list, as before.
- **Redshift: why is it slow today**, from the Queries tab. One answer (queries wait in line, one heavy query, or tables that need tidying), what helps with its price, and the day hour by
  hour. "See all" lists the queries that took longest, with search and pages, and Details says why each one did. Nothing changes before you have seen the plan and said yes. It works with
  the Redshift tool's next version; with an older one the tab is as before. The sample's Redshift shows it. Plug-in guide: "Why is it slow today".
- **Follow a person or a thing in CloudTrail**, with CloudTrail's next version. The card of a change has "Find the cause": everything that happened to its server, bucket or other thing, and, for
  admins only, everything its person did. Each is a page by day, 7, 30 or 90 days back, with search, pages and a file; the file about a person comes with a reminder first. Lamps
  shows it in the sample copy, under Lamp changes. Plug-in guide: "A list under a row" and "A list by day".
- **S3's Clean up tab**: what you pay for and probably do not need, the highest price first, with search, round buttons and pages, and a second page with the rule that keeps it
  clean. Nothing changes before you see a plan and say yes. It works with the S3 tool's next version. The sample tool's Clean up shows it, also with nothing to clean up and
  with something wrong. Any tool can now have several pages in one tab. Plug-in guide: "Several pages in one tab".
- **Glue: Chains and All runs.** Chains shows what starts what, with a small bar for the steps; a chain that stopped shows where and why, and starts again from that step
  after a plan and your yes. All runs lists every run of the last 30 days with search, and what failed most. They stand
  under Crawlers and jobs. It works with the Glue tool's next version; the sample copy shows them. Plug-in guide: "Several pages in one tab".
- **Bedrock: what each app spends.** "Your apps" is a page of its own: each app with what it spent, what is likely this month and its early warning, with search, filters and pages.
  An app has its month day by day, its models, and an early warning that an admin sets at an amount; it only warns and never stops an app. "See cheaper models" puts two models side by
  side with prices, and changes nothing. It works with the Bedrock tool's next version; an older one opens as before. Plug-in guide: "A page without a tab". The sample tool shows the
  same parts under Energy, "What each room uses".
- **Costs shows what you can save, and a budget for each project**: two tabs, Savings and Budgets. Savings lists what your tools found that you pay for without need, with how sure
  that is, what you can do and a link to the tool. Put a find off for one or three months, or say that it is not for you; Undo takes it back. Budgets shows how each project's
  month goes against its budget and warns early. Neither changes anything in AWS. It works with the Costs tool's next version; the sample copy shows both.
- **The month report**: a card on the page where a tool's money is, for Costs, EC2, Redshift and Bedrock with those tools' next versions. "Open the report" shows
  one month: the total, how much more or less than the month before, what went up first (by project, owner, server, model and so on), what is not known, and
  Download as CSV. Previous, Next and a list go to other months. A tool without a report has no card. The sample's Costs and Lamps show it. Plug-in guide: "A month report".
- **What is missing in the Catalog, and filling it in by file**: a tab on the Catalog page, beside Find data and Words. It counts what has no description, no owner or no mark by tool,
  database and schema, and lists it with the most used first. Download the list, fill in the empty cells and bring the file back: you see every change before
  anything is saved, first those that replace what a person wrote, and Undo takes the file back. Only an admin of Catalog can bring a file back. An older Catalog has no such tab.
- **Download as CSV on the long lists**, at the top right, with what the file will hold under it: all of the list, or only what you filtered. More than 5,000 rows
  come as one file too, with progress, Stop and Try again. It works for EC2's servers, Redshift's warehouses and backups, CloudTrail's changes and risky changes,
  and the Catalog, with those tools' next versions. A list whose tool has no file has no button. The sample tool's lists show it.
- **Start or stop several at once.** A tool's list can have a tick on each row and one button for all that is picked. One plan says what happens to each, what it saves or costs, and
  what is left out and why; nothing changes before your yes. The result names any that did not work, and Undo shows a plan of its own first. It works once a tool sends it; the
  sample tool's Motors show it. Plug-in guide: "Several at once".
- **On and off times, and backup times, for several servers at once.** Tick servers, answer one form, and one plan names who gets them and who is left out, and why. The result
  names any that did not work, and Undo asks first. EC2's Backups tab shows each server's backup times; saving them is off until its permission is added, and the page says so. It works
  with the EC2 tool's next version. The sample tool's Lamp times show it. Plug-in guide: "Several at once, with a form".
- **On and off times for a server, on EC2's Schedules tab**: every server with its times, a button to set them, and what waits for an admin's yes. Pick every
  night and weekend, your own days and hours, or never; a picture shows the week, and you see what will happen before you save. It works with the EC2 tool's
  next version; with an older one the tab is as before. The sample tool shows it under Lamp times.
- **Costs warns early about the monthly budget**: a box on Overview and a line on Home when the month will likely go over, when 80% is spent (if you choose
  it), or when it is over. The budget has a card of its own, with the month drawn against it. Going over stops nothing. It works with the Costs tool's next version.
- **Costs shows how much of the limit for reading is used**, and asks for a new yes when you raise that limit, with both amounts on the card. It works with the
  Costs tool's next version.
- **A tool can ask with cards**: each pick is a box with a sentence of its own, then what will happen, what will not change and how to undo it. Work that takes a while
  shows its steps in the card and moves by itself. First used for pausing a Redshift warehouse by itself, and for starting a paused one, tidying it and pausing it
  again; it works with the Redshift tool's next version. In the sample copy: Lamps, Fans, cellar-fan, "Pause by itself, to try". Back is there too when a plan
  is only shown, and when a button on such work is refused because the work ended meanwhile.
- **Sign-in groups: pick the role from a list.** When the tool sends the roles it knows, the form shows them with a search; a role that is not on the list can still be typed.
- **A change refused at the last step has buttons too**, such as Close it and Back to the form, when the tool sends them. Before, only a refused plan had them. The sample tool shows it under Fans,
  New fan, with the firewall group `opens-later`.
- **A card of figures without rows says the tool's own words** (`empty`), as other cards do.
- **Redshift's settings as cards, and "Which warehouse?"**: the AWS account, what Tidewater may do, what is set up here and how to turn it off; and a list to pick the warehouse from, with
  search and pages. It works with the Redshift tool's next version; with an older one the settings page is as before. The sample console has a made-up Redshift to try both.
- **A tool can say in its own words what a role may do there** (`role_words` in its manifest). Settings, People, "What each role may do" shows them under the general sentence, for a tool where
  "Can change nothing" is not quite true.
- **More choices in New server**: the network's shared way out, a firewall group you already have, and on and off times. The plan has Back, with your answers
  kept, and a button that gives the server a way out. When a firewall group lets the internet in, the card has Close it, and leads on to your server once the
  port is closed. It works with the EC2 tool's next version. The sample tool shows it under Fans, New fan.
- **Groups and roles for Redshift**: which AWS role each sign-in group gets, for My access, saved in one press. With search and pages, and a group can be added by its ID.
- **See everyone's queries**: the one line a database administrator runs in the warehouse, to copy or to send, and a check that it worked. The sample console has a made-up
  Redshift to try both. Plug-in guide: "Groups saved in one press" and "Steps somebody does outside the console".
- **Settings, Amazon EC2 is a page of its own**: what EC2 may do, in which AWS account, the two things it only reports until you switch them on, and its sign-in groups.
- **Sign-in groups**: which AWS role each group signs in with, for My access, with a search and pages. Made for any tool that keeps such a list; an older tool stays as
  it was. Each change is shown first and needs a yes. The sample console has a made-up EC2 to try both. Plug-in guide: "A settings page the tool answers itself".
- **Costs: Project and owner.** A fourth way to split "Where it goes": each project with who owns it, how much has both tags, what you can still tag and what never can. With
  search and pages. It needs a Costs tool that sends the list; with an older one nothing changes.
- **Costs: What changed is a page of its own**, in place of the small card: this month against the month before in short, then every change with since when, and See why
  with its days. Asking AWS for more costs 1 cent and happens only when you press the button that says so.
- **In the sample console, the buttons of the made-up Costs tool work.** They were refused as coming from another site.
- **Amazon Bedrock's pages**, for when the Bedrock tool is plugged in: Overview, Models, Limits and Guardrails, and its settings, on a computer and a phone. The sample copy shows them when the tool is
  installed.
- **A tool can send a settings page of its own**, with switches that show what would change first, and a list it searches and pages itself. The sample tool has one. Plug-in guide: "A settings page the tool sends".
- **Small parts any tool can use**: a bar under a value, cards under a list, a period for the whole page, old addresses of a tab, and the tool's own words after a change. Plug-in guide: "Small parts of a page".
- **A tool can send a long list one page at a time** (`paged`): search, filters, "1 to 10 of 3,000", Previous and Next, all kept in the address. The person and the thing in a row can stand in
  bold (`parts`). The sample tool has one with 3,000 made-up changes: Lamps > Lamp changes. Plug-in guide: "A list in pages", "Words in bold".
- **A tool can send its settings as rows**, each changed only after a yes (`settings_page`). Plug-in guide: "Settings as rows".
- **Lists with thousands of rows can be searched and paged.** The tool does the searching, so the page stays quick: a search box, a pull-down, and Previous and Next. It works with
  tools whose next version sends it; Glue is the first.
- **A tool can send its settings as rows**, each changed only after a yes, also with a value to type (`settings_page`). Plug-in guide: "Settings as rows".
- **A long list can have round buttons with counts**, a line under the status, a button in each row and a bar beside an amount. Plug-in guide: "Long lists".
- **The sample copy has AWS Glue**, with an Overview, Databases and tables, Crawlers and jobs, Costs and its settings. A card at the foot of Overview shows the pages as usual, with nothing in them, or with something wrong.
- **A page can lead to another page of the same tool**: press "Failed last time" and the list opens with only those. Old addresses of pages that were joined lead to the new one.
- **Home says one number of tools everywhere**: the ones plugged in here. The list below counted those still to come too.
- **A field in a tool's form can have one link to an AWS console page** (`help_link`: `label`, `url`), after its help and opened in a new window. Only
  `https` pages of AWS's own console and its sign-in site become a link; any other address is refused and its label shown as plain words. Nothing
  changes until a tool sends one. The sample tool's New lamp form shows one under Room. Plug-in guide: "A link beside a field's help".
- **The service has a memory limit**: a console installed with apt is slowed above 744 MB and stopped and started again at 768 MB, so one
  that runs away cannot take the machine down. It normally uses 80 to 110 MB. The journal and `systemctl status` say when it was the limit. To set your own limits: `sudo systemctl edit tidewater-console`
  (docs/apt.md, "Memory limit"). The Docker image is unchanged.
- **The package installs a sample copy of the console beside the real one**, on port 21190: made-up people and data, no
  way to AWS. It starts when someone opens it, stops after 15 minutes without use, and keeps nothing on disk. It has its own memory limit: slowed
  above 744 MB, stopped at 768 MB and started again at the next visit. To set your own: `sudo systemctl edit tidewater-console-sample`.
- **The sample copy shows the tools you have installed**, each with its own made-up data: S3, EC2, Redshift, Costs, Catalog, Bedrock, CloudTrail and Glue. They run only
  while someone uses the copy, inside its locks. Your real tools are not touched.
- **Sign in to AWS on a bucket's Files page**, each person with their own sign-in: compare a code, allow it in AWS, and your files open. You can then look,
  download and upload as far as your own AWS access allows. The sign-in is kept in memory only and is gone when you sign out. If you signed in to the console with
  AWS, only your own AWS sign-in is taken, not one somebody else allowed. With more than one role in AWS you pick
  which one to use, can keep it for next time, and can change it later. It needs your team's AWS sign-in address.
- **Your team's AWS sign-in address in Settings, AWS connection.** An admin adds it once, can try it, and it works at once, with no restart. It is filled in by itself
  when a tool's setup asked for it. An address in the console's settings file still wins. Without one, the Files page says who can add it.
- **A page for each tool.** Before a tool is installed, its page says what it does and shows the one line that installs it, to copy. The page
  changes by itself when the tool is there. You then turn the tool on in seven steps on its own page. Tools go in any order, and one left
  half-way holds up no other. Later you can change what Tidewater may do there. It works with tools whose next version sends such a page.
- **Costs is one of the tools you can add**, with its own page and the same seven steps as EC2 and Redshift. It only reads, so there is nothing to pick at
  "What it may do". It works with the Costs tool's next version.
- **The menu shows the tools you can add**, with "Not installed" or "Off" beside them. On a new console Home starts as a list of them.
- **A tool added later is told which AWS account and region your other tools use**, so it need not ask again. Connect AWS for S3 starts with that
  region filled in; you can change it. EC2 and Redshift use it from their next versions. Each tool still has its own role and its own yes in AWS.
- **My access: a page where people see what they can use in AWS**, what they can do with it and who owns it. Off until you turn it on in
  Settings, People's own access, after three checks. Someone with no role here then sees that one page and nothing else. It lists what the
  installed tools can tell, today buckets, and Settings names only that; nothing can be changed or asked for there. It says how long ago AWS was read, asks once more by itself when that
  is over 10 minutes, reads AWS again when you press Refresh (a tool may limit how often; S3 once a minute), and says when something is open to everyone in the AWS account.
- **My access needs one more attribute mapping in IAM Identity Center, `username`**: the name a person signs in to AWS with. Its page in Settings
  asks for it when you turn it on. The sign-in setup asks for four, as before, and a sign-in set up with four works on after an update.
- **Costs pages**, for when the Costs tool is plugged in: Overview, Where it goes and Not in use, on a computer and a phone. They show what the
  connected AWS account spends by tool, project and owner. Opening them asks AWS nothing; Read again says its price first, and the most it can
  cost. A reading that reached that most says so, with the last numbers kept. No page promises a next reading unless the tool names one.
  Costs are read by themselves only after one yes: a box on Overview opens a card with the choices, the price and the most a month.
  After that yes the page follows by itself until the first numbers are there, or the tool says why not.
  Home's card shows this month so far and how many things need a look, or why there are no numbers and what to do. It said it had no numbers.
- **Sample mode shows Costs and My access**, with made-up numbers and buckets, marked as made up. Nothing of it is in a real install, where My access
  stays off until you turn it on. With the sample tools switched off, neither is there.
- **After you raise the limit for Costs, one link on Overview gives the new yes** that daily reading needs. Somebody who may not change Costs' settings is no longer
  shown Save or that yes. "Not in use" says which regions AWS was asked about, and "How Costs works" names only the tools Costs has a list from.
- **A tool can run as its own user on this machine**, and its entry can name that user (`account`). The console then talks to its port only when that user holds it.
- **Costs and Catalog hear at once when a tool is turned on**, off for now, connected again or disconnected, and once more when its first reading is done. Until
  now it could take an hour. On Home, a tool without an overview, as Catalog, no longer says "This tool has no overview page."
- **The console brings each tool's unused things to Costs**, about once an hour and when a tool is plugged in or out. A person sees
  another tool's things in Costs only if they have a role in that tool; the console's owner and admins see them all. When some are left out, the
  page says so. It works with the Costs tool's next version. A browser cannot reach these lists.
- **The fingerprints in those lists can't be tried back to an AWS account number**: the console makes one random key per install and brings it to its
  tools in the signed call. It works once Costs and the tools have their next versions; until then the lists go as before. The key goes only to tools on this
  machine or over https; when a tool is elsewhere without https, Costs' page Not in use says that its list came without the key.
- **The console brings each tool's list of tables and buckets to Catalog**, in the same way, for when the Catalog tool is plugged in.
- **Catalog pages**, for when the Catalog tool is plugged in, on a computer and a phone. Search by name, description, column or owner; see what a table
  or bucket is, how much it is used and who to ask. People who may make changes can describe it or put a mark on it: Recommended, Checked, Be careful or Do not
  use; an editor of Catalog can set marks. Glue's tables and databases say that they are Glue's. Checked, editors and databases work with Catalog's next version. An empty catalog says why, tool by tool, with Catalog's next version. The whole catalog comes out as one file. A setting turns off the names of the people who use a table; it says first that this deletes them. Services lists Catalog as coming.
  In sample mode the console brings the lists too, from real tools on their made-up data.
- **Catalog has a word list, and a table's page says who is responsible for it and whether to trust it.** The new tab Words holds what your business words mean and which
  tables go with them. On a table's or a bucket's page an editor of Catalog types an owner, sets the mark and picks words; everyone sees who changed what. The mark
  Checked takes the place of Recommended, which stays where it is until somebody changes it. Another mark now asks for a reason of its own. It works with Catalog's next version.
- **Questions on a table.** A table's or a bucket's page in Catalog has the tab Questions: everyone who can open Catalog asks and answers there, and the answer stays for the
  next person. Whoever asked can take a question back until it has an answer. The list says how many questions wait and shows only those. Nobody gets a message.
  An admin can delete any question or answer, after a yes and with Undo; "Who changed what" then says who did it and when. It works with Catalog's next version.
- **Find data in Catalog, with Glue's tables.** Glue's tables stand beside Redshift's and the S3 buckets, each with its Glue database. New buttons above the list, each with its number: Redshift
  tables and Glue tables apart, Checked, and Do not use. When Glue could not be read, the page says of when its tables are. An empty catalog leads to AWS Glue too. An editor of Catalog can describe tables and
  columns. It works with Catalog's next version.
- **One row of a list can open as a page of its own**, for a tool that asks for it: its buttons at the top, its facts in two columns, and a way back
  to the list with your search and filters kept. A line on it can have a button of its own, such as "Close it". Other tools keep the pop-up card.
- **A Refresh button beside a page's "As of" time**, on pages whose tool sends one. One press reads the page anew and shows it, with no
  question. If that fails, the page stays as it was and says so. While a tool is reading by itself, its page follows every 5 seconds.
- **The console's package says what tools it can carry**, `tidewater-console-tools (= 4)`, so a tool's package can ask for a console that has the
  parts it needs. No released console has the line yet.

### Changed

- **Clearer sentences** on the Weekly summary, Tell me, the pages for a new AWS account, the monthly budget, Savings and Catalog's My list. When the budget can't be read, Settings now adds that AWS sends the warnings
  itself. When the first setup can't save the chosen tools or the account number, it says so in one plain sentence, and the reason is in the console's log.
- **The console team's role is called `tidewater_admin`, not `edw_admin`**, where the settings name no other (`TIDEWATER_CONSOLE_TEAM_ROLE`). Nobody loses a right
  by an update: a group that your settings map to `edw_admin` stays on the console team, and a file that names its own team role works as before. One
  thing to check: a group already mapped to the word `tidewater_admin`, which did nothing until now, is on the team after the update.
- **A separate AWS account for Tidewater can be created from the setup.** Three short pages ask its name and its email address and give you a file for
  AWS, which creates the account under your main one. The setup then goes on in the new account, and says so if it was done in your main account by mistake.
- **An optional monthly budget**, as a fourth step of the first setup and in Settings, Budget. AWS emails you at 50, 80 and 100 percent of an amount you choose.
  You create it with your own AWS sign-in from a small file; Tidewater can read it, not change it. "Continue without a budget" is on every page before the last.
  It needs an S3 tool that can read budgets; without one nothing changes. Only an admin sees it. When the budget can't be read, the page says why.
- **The first setup is one straight path of three steps: Admin account, AWS sign-in, Your tools.** The steps stand at the top, and there is no menu
  until AWS sign-in is set up or skipped. An admin who opens another page before that is taken back to the page they were on. A console that is
  already set up, also one whose tools were turned on from their own pages, is not led into it. With no tool waiting it ends on Home, and AWS for each
  tool comes later, one at a time. It no longer asks for an authenticator app; you add one in Settings, Sign-in.
- **The first pages and the sign-in page look like the rest of the setup**: "Set up Tidewater", "Create the admin account" and "Sign in" have the same
  header, letters and colours. The three steps also stay on top while you connect a tool.
- **AWS sign-in is set up one question or task a page, with "Page 4 of 10" above the title.** It starts with the AWS account to manage, if you want to
  give its number, and says so when AWS's file seems to come from another account. Every page can be left with "Skip this and use only the admin
  account".
- **The AWS steps say where to click**, in the order and the words of AWS's own pages, and the button that opens AWS stands in the first step. If you give the
  address of your AWS sign-in page, "Add Tidewater in AWS" opens it. That address stays in your browser. Each name you type in AWS has a Copy button,
  and so has each message to the person who manages AWS.
- **Connecting Amazon S3 takes fewer pages.** The region's button downloads the setup file, and "Confirm on AWS" lists five steps; the longer page is behind
  "Open it another way". If you gave your AWS account's number, Tidewater compares it itself and no longer asks for its last four digits; when another
  account connects, it says so and connects nothing.
- **Help beside the title of the AWS pages**: "?" shows the steps in detail, and the star gives a text to paste into an AI assistant. Nothing of
  yours is in that text, and Tidewater sends nothing.
- **The console's own account is called the admin account**, on the sign-in page, in Settings, in People and in the menu; it was "the owner". Your name
  and password stay as they are. On a new console the name "admin" is filled in, and you can change it.
- **The console asks how people sign in: with AWS, or with the admin account only.** The question comes right after "Create the admin account", and is in
  Settings, Sign-in later. There is a message to send when someone else manages your AWS.
  Nothing changes for anyone until it is tested and switched on.
- **With AWS on, the sign-in page shows AWS first**, with the admin account behind a link. When AWS doesn't answer, or its answer is refused,
  the page says so and offers the password at once.
- **A test of the AWS sign-in that fails has a page of its own, "The test didn't work"**: what is wrong, the steps that put it right in AWS with the
  values to copy, and "Try again". An answer that comes too late, or in another browser, says so too.
- **When someone else manages AWS, that page has a message to send them** in place of the steps, with the console's addresses in it. You can go on to your tools and test again later.
- **"Test it again" by somebody outside the group that may sign in names that group**, with the steps to add them in AWS, or a message to send.
- **Settings, Sign-in can test the AWS sign-in again**, shows when it last worked, and can go back to the admin account only.
- **A role for an AWS group before anyone in it has signed in**: "Add a group" lists every group in AWS (with an S3 tool that can read them).
  Groups show by name, also in Settings, Sign-in, not by the long ID AWS uses.
- **The console's file for AWS follows the address you use** until AWS sign-in is on. After a change of address, set AWS sign-in up again with
  the new file.
- **Under your name in the menu: Admin account or Admin**, in place of "console team".
- **Settings, People: who can use the console, and their role in each tool.** It lists the people of the AWS group and those who have
  signed in, where each role comes from, and when they last signed in. An admin gives a person or a whole group a role, signs somebody
  out, and reads what to do in AWS to add or remove someone. A tool's admin sees the page for that tool. When AWS doesn't let the
  console read the group, the page says so and shows who has signed in before.
- **"No role" for one person in one tool.** It counts before their group's role and before "Viewer in every tool".
- **Somebody with no role yet is told whom to ask**, by name, on a page of their own.

### Fixed

- **A tool you just installed is in Settings, Updates at once.** It could be missing from the list for up to ten minutes.
- **A price just under a dollar reads "$1.00"** in Costs, not "100 cents".
- **The console's log hides more kinds of secrets**, such as setup codes, Slack addresses and what AWS quotes from a request.
- **On an iPhone a tap on a text box no longer zooms the page.**
- **On a phone, words cut with dots can be read by touch.**
- **An open pop-up card comes back on Back, Forward and a reload**, as far down as you left it, with the range and zoom of its charts.
- **A busy console is asked again by itself**, up to 3 times, before a page says so.
- **A tool that fails is no longer taken for the console being away.**
- **The search box and Home say what could not be read or drawn**, where they used to look empty.
- **Other users of the computer can no longer read the settings files** of the console, on a new install and after an update. A mode someone chose stays.
  `tidewater-console address` now needs sudo, as the other commands do, and says so in one line.
- **The console stays on during an update.** It used to stop first and start at the end, so an update that was cut off or went wrong left it off. Now the old version runs until the new one is in place.
- **`tidewater-console rollback` finds the versions from before also where the console was installed by itself**, as the install guide does. It said "there is nothing to go back to" on every such computer. The command it shows names only what is installed.
- **Security fix: where the settings file names IAM Identity Center, a sign-in started here counts only in the browser that started it.** The tile on AWS's sign-in page works as before.
- **Security fix: wrong tries to sign in can't be counted under a made-up address** by another user of the same computer. Only a proxy, with `url` set, says who is calling.
- **A tool you have no role for answers the same everywhere**: its settings, and Redshift's setup step for its queries, now say that it is not plugged in, as its pages do. They used to say that only an admin may
  change it, which told that the tool is there.
- **A tool that is still starting is no longer said to be not answering.** Just after an install, a tool that is too slow for its first question has 30 seconds: Home says
  it may still be starting, and asks again after 10 seconds.
- **The look Tide: an amber number on a small grey tile, as on Home, is a hair darker**, so it can be read as well as the rest.
- **A tool's list or budget that only says why it has no numbers yet is drawn, with that reason.** The page used to say that this console could not draw it.
- **A tool that is not on names its button as the button reads**: "press Turn on Servers (Amazon EC2)", not "press Turn on Amazon EC2".
- **My access says why when a tool's list is too old to show**, in the tool's own words, and its test sign-in counts only in the browser that started it.
- **Keyboard, in Firefox and Safari: after Tab the control's focus mark always shows and the whole control is in sight.** Firefox showed no mark on the
  only button of a pop-up opened with the mouse, and left a control half under the window's foot or the phone's tab bar; Safari left a box to type
  in under the tab bar. In every browser the last entry of a side menu that scrolls no longer loses an edge of its mark.
- **My access and its settings fit more than one tool.** The number of matched groups is no longer added up over the tools: with three tools, 3 groups
  read as 9. A group that one tool cannot match names that tool and what it lists, where it always said S3.
- **A plan that cannot be done from here has no confirm button.** It showed one that was then refused. Now the card shows the plan, the tool's
  words on why, and Close.
- **A change AWS has started says "Started"**, in blue. It said "Held", in amber, as if it waited for someone.
- **A form in a card has its own title**, such as "Spending limit of (name)", and so has its plan. It had the words of the button, "Change".
- **Connect AWS and step 4 of a tool's setup offer every standard AWS region the setup works in**, 34 in place of nine, and always the one your other tools use. A region that AWS
  keeps off until someone turns it on says so. China and GovCloud are not offered.
- **Each tool's setup opens on its own, in any order.** With two tools waiting, the second could not be opened until the first was done or
  skipped. Now Home has "Finish setup" for each, the list in setup opens any of them, and one left half done holds up no other.
- **Every tab of a tool that is off has the button that turns it on**, at the top and in the empty box: Turn on, or Connect again for a tool that is off for
  now. Only some pages had it, and the box sent people to Operate > Services. Someone who may not press it reads who can.
- **Someone who may only look sees one number of what needs a look**: the menu, Home and the header count each tool's health checks for them, and a
  press opens those checks. The menu and Home said 0 beside a tool that said 4. EC2 and Redshift, which draw their checks as a panel, count too, and
  "Open" on a tool's Home card leads to its checks.
- **An agent's page says it is for the console's admins** to anyone else who types its address. It said "Loading the agent" for good.
- **A plan asked for while its tool is still starting waits and asks again.** Just after a restart of the console the card stopped at "This
  tool is not plugged in just now". Now it goes on by itself, for up to about 12 seconds; a tool that was removed is still said at once.
- **A form opened while its tool is still starting goes on by itself**, as a plan does, for up to about 12 seconds. It stopped with Try again.
- **A plan that comes as a bill folds its technical lines too**, under "Technical details". They were not shown at all.
- **A form's refusal says each reason once**, beside its field, and no longer shows the field's inner key ("subnet: ...") at the top.
- **A tool's settings card says each reason once too**, without the inner key: at the foot of the card, and in the message shown when you have
  left the page meanwhile.
- **A sample console from the package leaves the real plug-ins folder alone.** When the home folder had one, it wrote its made-up tools there.
- **On a phone the owner's name is whole in a form's labels.** "from Owner" stood beside it and cut it after a few letters; it now stands
  under the name, and a long name wraps. On a computer nothing changes.
- **On a phone the names of a form's labels are whole too**, and what is typed beside them. A long one was cut at the end of its box; now the box
  grows with it. On a computer nothing changes.
- **Words in a tool's table no longer break in the middle.** A code or a time (us-east-1, 9 hours) stays on one line. Columns with no room
  go under the name, with their label; the page never scrolls sideways.
- **A plan card shows the title the tool sends**, such as "Make orders-api?". Without one it keeps the words of the button.
- **A tool's list opened in a pop-up card shows its rows**, with search, filters and buttons. The card was empty, as with Redshift's
  "Switch or add". A row opens in the same card, with Back.
- **Security: only someone on the console's team is told the name of the team role.**
- **`apt install tidewater`, the whole set, shows the address and the setup code** at the end, as installing the console and a tool by name does.
- **"Test it again" in Settings, Sign-in no longer says "Worked" for somebody who could not sign in**: when AWS sends no groups, the page "The test
  didn't work" says so. Somebody outside the AWS group, or whose sign-in has ended, is told that too.
- **AWS's answer to a test that comes after the console was restarted shows a page**, not raw text.
- **An AWS file far larger than a real one is refused when you upload it.** Before, the console kept it and could not read it back, and AWS sign-in was off
  for everyone after the next restart. The admin account still worked.
- **A setup page left open from before AWS sign-in was turned on can no longer switch it off** with "Skip this and use only the admin account". Nothing
  changes, and the page that is due now opens. Settings still switches it off.
- **A choice you may leave out is no longer picked for you when it has only one answer.** With one folder layout in Settings, New bucket
  gave every bucket that layout, with its folders and the days after which their files are deleted. It now starts at "None", and can be
  set back to None. A choice the form needs, or that the tool starts with, stays filled in. Where such a choice is a row of two to four buttons, "Clear" beside them takes the pick back.
- **Security: Sign in with AWS never makes an email address or a name the admin.** The test sign-in refuses it and names the attribute mapping to
  change in AWS. A sign-in that is already on stays on; "Test it again" says when it needs this.
- **Security: nobody can put their own AWS sign-in into your browser.** AWS's answer counts only in the browser that asked for it.
- **Security: Sign in with AWS, after a read of it with attacks tried.** A very long ID or group name is no longer cut short, so it can't pass for
  another one; nobody gets in at the moment AWS sign-in is switched off; an answer with a broken signature is refused in words, not with an error page.
- **Security: a person who signs in but has no console role is refused every tool, by the server.** Someone in none of the console's
  groups could open the pages a tool shows to everyone, and could plan and apply a change there. "Everyone" now means everyone with a
  role. Each signed call to a tool also says whether the person is on the console's team, so a tool can keep changes to the team.
- **Security: such a person is not told about the setup either**: not which tools there are or are plugged in, not the owner's name,
  not how far setup is. Someone who is not signed in is not told how far setup is, once there is an owner.
- **Who has access: two rows of one person have their own names for a screen reader.** Remove and Details now also say the level.
- **The first setup tab notices by itself that AWS brought you back in the other one.** It stayed on "Next stop: AWS" until it was
  pressed or looked at again; now it says "You're back from AWS" within a few seconds.
- **An open search list never lies over the form's buttons**, and a press anywhere outside shuts it, on a phone too. In a pop-up card that
  press shuts only the list, not the card.
- **"Nothing needs you" and "All clear" no longer show beside something that needs a look.** The header, Home and a tool's own page say
  "Something needs a look" or "1 needs a look", in amber.
- **A stop or restart of the console lets a running change finish**, for up to 75 seconds, and takes nothing new meanwhile.
- **Security: such a person is not told about the setup either**: not which tools there are or are plugged in, not how
  far setup is. Home names whom to ask for a role: the person who set up Sign in with AWS, or the person who runs the console. Someone who is not signed in is not told how far setup is, once there is an owner.
- **The console keeps how people sign in**: AWS, or the admin account only. The admin account always works. When AWS is switched off, or its
  group or admin changes, everyone but the admin account is signed out.
- **Security: being in the AWS group makes nobody an admin.** The group picked with Sign in with AWS is who may sign in; anyone else is
  refused at sign-in. The person who did the test sign-in is an admin, by their AWS person ID, and the others start with no role or as a
  viewer in every tool, as picked. **On a console that had AWS sign-in on**, the people in its admin group may still sign in but have no
  role: sign in with the admin account and set AWS sign-in up again, or give them roles.
- **An admin who signed in with AWS can set up a tool.** Only the owner could. Each person's AWS sign-in in setup is their own.
- **The two first pages are shorter**: the setup code, and "Create the admin account". The authenticator app is in Settings, Sign-in.
- **Every setup page has a link "Back to the console" at its top.** It leaves setup as it was; Home still has "Finish setup".
- **Home and the header say the same when a tool is broken.** The pill was red and said "Nothing needs you"; it now says "Something is
  broken" and leads to the Now box. The line under the greeting names the tool, and "All clear" no longer shows beside it.
- **Every setup page has a link "Back to the console" at its top.** It leaves setup as it was; Home still has "Finish setup".
- **"1 needs you" beside a tool page's title now opens what needs you**: one item opens to be answered there, more open as a list. It
  was plain words, or led only to the top of Home.
- **A list with nothing in it shows one message** and no longer a count ("0 servers") above it.
- **Times inside a tool's sentences are in your own time zone**, like the console's other times: "2026-12-24 05:21 UTC" stood beside
  "Live 00:25". The exact UTC time is on hover. Commands, file names and Details stay as the tool sent them.
- **Long names in the side menu wrap to a second line** instead of being cut off after a few letters. A name longer than two lines is
  cut there, with the full name shown when you point at it. Short names look as before.
- **The question before "Disconnect" says what connecting again takes and costs**: deleting the stack, making a new one, and a new
  encryption key each time, while the old key goes on costing about $1 a month until you delete it in AWS.
- **The open list of a search field is no longer cut off by a short pop-up card.** It reaches past the card's edge, with one scroll
  bar, and opens over its box where the screen has more room there. A tool may also send a line as grey, not to be picked
  (`disabled: true` on a choice of a `search` field).
- **A button that leads to one tool's setup step opens that step**, also when another tool's step is still waiting. It opened the
  other tool's step first, which had to be done or skipped.
- **The apt package no longer carries the addresses of the two lists it never asks for**: the list of releases and the list of tools.
  Settings, Updates and "Tools you can add" look the same. A console run from a copy of the source fetches both as before.
- **Setup with two tools no longer gets stuck after "Skip for now".** The first tool's skip was forgotten at once, so the second tool's
  step said "Finish the steps before this one first." and could not be opened or skipped.
- **A setting's name may be up to 120 characters long** (it was 60). The console refused a whole tool when some of its plainer
  setting names were longer.
- **An empty page of a tool that is not turned on no longer says "It fills in by itself"** to people who are not administrators either.
- **Home's "Health checks passing" has a grey icon** while nothing has been checked, not a green one.
- **Long choices in a setup step are shown in full**, as rows to pick from whose words wrap. The list box cut them off.
- **A tool that is not turned on never looks fine**: its agents read "Not set up", with a grey dot in the menu, and Home's Agents number
  no longer says "All fine" for them. An empty page of such a tool no longer says that it fills in by itself.
- **An empty page of a tool that says it can't connect to AWS no longer says "It fills in by itself"** under it.
- **An agent that has not run yet has a grey dot in the menu**, not a green one.
- **The tool list no longer says that Tidewater resizes Redshift warehouses.** It does not.
- **A refusal never shows a green tick.** When a tool refused a change, held it, or said a question was no longer open, the short
  message in the corner had the green tick of a success. It now has an amber mark. A tool's settings save that the tool refused in
  its answer said "Saved."; it now says the tool's reason.
- **Settings, Naming keeps another tool's table in the shared naming file**, value for value, at every save. It called the file broken and
  a save there deleted the table. The page now names such a table under the list, which also shows a misspelled one. A file that cannot be
  read at all is no longer saved over: the page says what to do.
- **Settings, Naming: a mistake in one service's pattern no longer costs the others theirs.** With a mistake in the S3 table, a save dropped
  the Redshift pattern too, and the page showed the tool's own in its place. The good pattern is now shown and kept, and every mistake is said.
- **Settings, Tags no longer saves over a tag rules file it cannot read**: one that is not TOML, is not plain text or may not be read. It is
  left as it is, and the page says what to do.
- **On a phone, a short value on a row's own page stays whole.** Beside a long line, "4 tags" broke inside the word. A long id may still break.
- **When AWS refuses, the tool's own sentence is shown**, for example which permission is missing, in place of "something went
  wrong on its side; try again in a minute". The general line stays for a tool that sent nothing a person can read.

### Removed

- **The look "Tablet dark" is gone** from Settings, Appearance, from the switch at the menu's foot and from the "You" card
  on a phone. A browser that had Tablet dark saved opens as Midnight, with no error (see "Eight looks to pick from" under
  Added). The tablet view itself (full screen, big clock) stays.
- **The "Open as tablet" button is gone** from Work queue pages. The tablet view itself stays: a page a tool
  sends for a wall tablet opens as before, and any summary page still opens that way with `?display=1` on its address.

### Added

- **A list's rows can have their own buttons**: two on the row, the rest behind "•••". A light change such as Stop asks in the row
  itself ("Stop it" / "Keep running"); one with a cost, notes or a name to type still opens the plan first. A list can also have
  columns that sort, filter chips with counts, a moving dot while something is on its way, and a sum at the foot; on a phone each
  row is a card. It shows once a tool sends it (Amazon EC2's servers first); the sample tool has it under Fans.
- **A tool can mark a button or a plan as turning something off** (`warn: true`): it is drawn red, as a removal is, with no name to
  type. The plan and the confirm are the same. Tools that do not send it look as before.
- **One answer in a tool's form can hide a choice in another field**, so a choice that would be refused is not offered. A pick that
  gets hidden moves to the starting answer the tool names. Nothing changes until a tool asks for it (Amazon S3's Encryption first).
- **A tool can lead to its own setup step**: its page, a button or its Needs you item opens the step in the same window, also after
  "Skip for now". A tool that waits for its setup reads "Not set up" on Home and in Now, not "Idle".
- **Upload and Download buttons on a tool's files**: a tool can send a folder as a page with an Upload button (or drop files on
  it) and Download on each file. Each upload shows how far it is and can be stopped; a name that is already there asks: Replace,
  Keep both or Skip. For now they show with example files only: until the console can sign you in to AWS with your own sign-in,
  your own buckets keep the commands to copy.
- **A sample console can start when someone opens it and stop when nobody uses it** (for the sample
  copy). Handed a listening socket by systemd, the console serves on it and opens none of its own. With
  `TIDEWATER_CONSOLE_IDLE_STOP_MINUTES` set, a sample console stops itself after that long without a request; a real
  console refuses the setting. The two service files for the copy are in `packaging/sample`, with what they lock.
- **A sample console says "Sample data", one word everywhere**: the banner at the top of every page reads "Sample data:
  made-up people and made-up data. Nothing here reaches AWS. Changes you make are gone when the console restarts." The
  window's title starts with "Sample" ("Sample · Home · Tidewater") and the menu says "Console · Sample" under the product
  name, so a sample tab is never taken for the real one. A tool's page that carries `example: true` is labelled "Sample
  data" (it was "Example data"). A console that is not a sample shows none of it.
- **A "Who has access" card for tools** (`access` on a detail page, docs/console-plugins.md section 4): one row for each person, group
  or role with their level as a list and Remove, public access in one line, a search field past ten rows. It shows once a tool sends it.
- **The confirm step shows plain steps, with the exact calls folded**: when a tool sends its plan as plain
  steps (`steps`) and exact calls (`details`), the card lists the steps, with the cost, the notes, the line about undoing and
  the box for the name in view, and keeps the calls under one closed row, "Technical details", with a Copy button. A tool that
  sends only its full text has it shown whole. Nothing in the card scrolls by itself any more: the card scrolls. What is
  applied is the same plan, sent back exactly as it came.
- **A tool's card can list who can open a thing**: counts to press that filter the list, a search box, filter buttons, pages,
  rows that open in place and say why, a check under way, and closed parts at the end. "Check again" fills in the same card. Any
  tool can send it (`who` on a `detail` page); an older console shows the same as plain rows.
- **Folded rows on a tool's card**: a fact with `fold: true` is one closed row
  with its name and what it is for; pressed, its text and Copy button open inside. A pop-up card shows the page's own
  `line` first, above its buttons. Copy boxes on a tool's card wrap long lines instead of scrolling sideways.

- **The owner's sign-in page says why after an update**: sign-ins are kept in the console's memory, so
  an update signs everyone out. A browser that was signed in before the update now reads "Tidewater was just updated, and an
  update signs everyone out. Sign in again." The console notes the version it ran last in `version.json` in its state folder;
  a console from before that file, with an owner already made, counts as an earlier version. A plain restart, a fresh
  install and a browser that was not signed in see no line.

- **Connect AWS says that Tidewater can read people's contact details from IAM Identity Center**, if the account uses it: in a
  row of its own on the first page, and with the four permissions by name under "Show the exact rules". The role already had
  this right; no permission was added.
- **Connect AWS says that AWS lets Tidewater change the settings of any bucket in the account**, not only its own: who may use it,
  public access, encryption, clean-up rules and request numbers (AWS charges for those while they are on), and delete an empty one. In
  a row on the first page, and with the permissions by name under "Show the exact rules". Tidewater itself does this only on
  buckets it manages: the ones it made, and any you ask it to take over. No permission was added.
- **Connect AWS says how files can still go or be opened**: AWS blocks Tidewater itself from your files, but a clean-up rule makes AWS remove
  old files, and a rule about who may use a bucket can let someone else open or change them. On the first page, under "Show the exact
  rules", in the "Explain with AI" text and in the notes for the person who manages AWS. No permission was added.

- **Connect AWS: the first tab says "You're back from AWS", and stays on it until it is refreshed.** "Go to AWS" opens
  AWS in a new tab, and AWS's last page brings you back to Tidewater in that tab. The tab you started in stays as it was
  until then. The next time you look at it, it shows only "You're back from AWS. Carry on in the other tab. You can close
  this one. If you already closed the other tab, refresh this page.", whatever page setup has reached in the other tab
  and also after setup has ended. It has no button, and nothing in it acts on setup, the browser's Back included.
  Refreshing it makes it a tab like any other, on the page setup has reached. A first tab that the browser never reports
  as looked at again stays on "Next stop: AWS", draws no later page by itself, and shows the line at its next press
  instead of acting. The same tab coming back from AWS ("Open AWS in this window instead") never shows the line.

- **Connect AWS: "Next stop: AWS" lists AWS's pages one by one, and opens AWS in a new tab.** A card "On AWS, page by page"
  names each of AWS's pages by AWS's own title and says what to press on it: the four pages where you upload the setup
  file (Create stack, Specify stack details, Configure stack options, Review and create), then the stack's page and its
  Outputs tab. It says where nothing is to be changed and why AWS asks for
  the tick. "Go to AWS" now opens AWS in a new tab, so the steps stay in view; "Open AWS in this window instead" is
  under it. A value typed into the paste box is always called a pasted one on the next page, also when another tab had
  moved setup on.
- **Connect AWS: "Is this the right account?" asks for the last four digits of the account number.** On every way back,
  AWS's link and the paste box, the page no longer shows the account number: you type the last four digits you see on
  AWS's own page, and the connection is tested only when they match. Wrong digits connect nothing and keep your answers;
  after five wrong answers in a row the value from AWS is cleared and you start again at the AWS page. A pasted value
  now goes to this page first instead of straight to the test. The account number is not sent to the browser before the
  digits match, and a refusal never names it.

- **Connect AWS: "A new account, kept apart from my others" says it isn't ready where it is offered.** While the tool can't
  make a new account from here (its own setting, off as it ships), the answer's line reads "Not ready yet in this version.
  For now, make the account at AWS yourself, then come back and choose "An account I already have"." Picked anyway, the
  next page says only that, with Back. The console asks the tool once every ten minutes (the new account's template:
  refused while the setting is off). With the setting on, the answer reads as before.
- **Settings, Disconnect from AWS names the stack by its saved name** (from the connection), in its link and its words,
  and says what a kept key costs: "A kept key costs about $1 a month until someone deletes it in AWS."
- **A form can keep a group of settings locked.** A tool may mark a group of a form's fields as locked: the console
  then shows the group as one greyed line with its starting answers and a button. The button asks you to tick a box
  before the fields open; "Back to the safe defaults" puts them back and locks the group again. The form tells the
  tool whether the group was still locked. A form whose tool sends no such mark looks exactly as before.
  For tool makers: `locked` on a form field, contract section 4, "Locked groups".
- **A pull-down can show "Add a new …" with a text box and Add, where the tool asks for it.** Where a tool's form lets
  you type an answer of your own in a pull-down (a `choice` with `allow_other`) and the tool also sends the new hint
  `other` on that field, the last entry reads "＋ Add a new project…" (after the field's label) in place of "Other…".
  It opens a small text box with an Add button; the new answer joins the list and is picked, and the name at the top of
  the form follows. Escape goes back to what was picked. The tool may put its own words for the entry and the box in
  `other` (contract section 4). Every other pull-down is unchanged: one with `allow_other` alone still ends with
  "Other…" and its plain text box.
- **Stable or Edge, where apt installed Tidewater.** Settings, Updates says which versions this computer gets. Picking
  the other tile shows how to switch: one line that you run yourself, `sudo tidewater-console channel edge` (or
  `stable`). The line changes one file, the one that says where this computer gets Tidewater from, and installs
  nothing; it first makes sure Edge is offered there. Going back to Stable keeps the version you have until Stable
  catches up with it. `tidewater-console channel` alone says which one the computer follows. The page switches nothing.

- **Settings, Updates where apt installed Tidewater.** The page no longer says it could not check. It makes no call to
  the internet: it reads this computer's own list of software and shows each installed part with the version installed
  here and the newest one offered, and when the computer last looked. When something newer is out, or the computer has
  not looked for over a week, it gives one line to run yourself, which updates only Tidewater:
  `sudo apt update && sudo apt install --only-upgrade 'tidewater*'`. No Check now and no channel choice there; nothing
  is installed by itself. Home says when a newer version is out. Other kinds of install keep their page as it was.
  In sample mode the page shows made-up versions (apt on the computer is not asked), and when everything is up to date
  "How Tidewater knows" no longer speaks of "the line above", since no line is shown then.
  "This computer last looked" is now the time of the last look that worked, and nothing else: it could show the time
  the list was published instead, or the time of a look that failed. Where the computer keeps no such time the page
  says it is not known and shows the line that looks and updates.
- **Eight looks to pick from** in Settings, Appearance, in this order: Light (as before, and now what a new
  browser opens in), Cool light, Tide, Dim, Slate, Tide dark, Midnight and High contrast dark. Each changes colours only.
  **Auto ("match my computer") and the old Dark are no longer offered:** a browser that had Dark (or Tablet dark) saved opens as
  Midnight; one with nothing saved, or anything unknown, opens as Light, whatever the device's own dark setting says. The row of
  looks at the menu's foot (and in the "You" card on a phone) is now one small link, "Theme", to Settings, Appearance. The
  computer's own "more contrast" and Windows contrast settings work as before, over any look. Paper is still always light.

- **Connect AWS: the link back from AWS needs this step's return key.** The console makes a key when the setup file
  is first made (a new one for a different account and when the details change), writes it into the stack
  (`ReturnKey`), and keeps a value that comes back on `/setup/aws` only when it carries that key; any other goes to the
  paste box with nothing kept. The paste box needs no key. The key is never logged.

- **Settings of a tool: "Needs your yes" is now "Asks you first"**, on the list and in the card, with this line under it in
  the card: "Saving here doesn't change AWS yet. The change waits under Needs you. Once you agree to it there, Tidewater
  still asks before it changes each bucket." A setting that is not about single buckets sends its own true line in its
  place (new field `asks_line`, with `needs_aws`). Help under a box in that card is shown whole when it fits on two lines; "more" stays for longer help.

- Connect AWS in one visit. Setup shows what Tidewater will do in your AWS account, asks which account and where your buckets
  should go, and gives you a small setup file, made on this computer with your answers in it, to upload on AWS's own page.
  Nothing is kept online by anyone. A link on AWS's last page brings you back; you check it is the right account, and
  Tidewater tests the connection before anything is connected. If the link can't bring you back, you paste one value
  instead. If you give the stack another name on AWS, Tidewater uses that name where it tells you which stack to look at
  or delete. Back works on every page and your place is kept, also after you close the page. The S3 tool has to offer this
  way of connecting; with a tool that doesn't yet, Connect AWS works as before.

- Settings has a page "Disconnect from AWS", for the console team. It shows which AWS account this computer is connected to
  and gives the link to AWS's own page where you delete the stack; "Disconnect this computer" takes this computer's sign-in
  away, and asks first. Nothing in AWS is deleted by the console. It is in the Settings menu, and it asks the installed tool
  what this computer is connected to. After you disconnect, it goes on showing the stack and its link until you say you
  deleted it; then setup starts at Connect AWS again. The last setup page's "To undo" line names the page. To
  switch the page off, set `TIDEWATER_CONSOLE_AWS_DISCONNECT_PAGE` to `off`.

- Connect AWS starts with one question, "Which AWS account should Tidewater use?": an account I already have, a new account
  kept apart from my others, or I don't have AWS yet. It shows one short step at a time, with a button that opens the right
  AWS page and the rest under "More help". You can stop and come back to the same step.

- Connect AWS asks for the account, the role and the region on a page each, and picks nothing for you. Your main account is marked as
  not recommended for buckets.

- Back works on every setup page, with the page's button and the browser's, and keeps your choices. A page that is making things
  stays until you choose Continue. The last page says what was set up, where, and what to do next.

- Settings > Sign-in, for the console's admins. AWS IAM Identity Center is set up there one step at a time: download the
  console's file, what to click in AWS, upload AWS's file, a test sign-in that shows the person and their groups, the admin group,
  on. It goes on where it was left. The owner can turn on the authenticator app there if it was skipped during setup. A
  console whose settings file names its sign-in shows it read-only (docs/first-run.md).

- The setup's sign-in pages are easier to get through: a refused password keeps the name and says what is wrong at the box, and the
  authenticator app has a QR code to scan, with the key to type under "Can't scan it?". After it, setup always goes
  straight on to the AWS steps.

- The message after the install stands out: a banner, then three numbered steps with the address, the certificate to check and
  the setup code. `sudo tidewater-console setup-code` and `tidewater-console address` look the same.

- The first run. A console installed with apt starts live and prints its address, its certificate's fingerprint and a
  setup code. With the code, the owner makes a name and password (at least 14 characters) and may add an authenticator
  app. HTTPS on the local network by default, with a certificate the machine makes for itself. IAM Identity Center can
  be set up from the console with its metadata file and a test sign-in; the owner's sign-in stays as the way back in.
  `sudo tidewater-console setup-code` covers a lost password, a lost phone and an expired code (docs/first-run.md).
  Reviewed for security before its first release: someone who guesses the owner's
  password locks out only their own address, and many addresses together are slowed down.

- Before the console sends a tool on the same machine anything, it checks that the tool's port is held by the console's own user
  or by root (Linux). AWS credentials go to a tool on another machine only over https (docs/tool-steps.md).
- Tablet view keeps the tablet's screen on while it is open and in sight, in browsers that can (Chrome, Edge, Safari from 16.4, Firefox
  from 126; the console must be opened at a secure address). A tablet saving power, or one whose browser cannot, goes dark by its own
  setting as before; the page says nothing either way.

- Right-to-left languages. In a browser set to Arabic, Hebrew, Persian, Urdu or another language written from right to left, every page and
  pop-up is mirrored: the menu is on the right, lists and forms start there, and arrows point the other way. Numbers, times, code, charts and copy
  boxes stay left to right. The console's own words stay English.

- A list of every keyboard shortcut: press ?, or "Keyboard shortcuts" at the foot of the search box. It shows the keys of
  the computer in use (⌘ on a Mac, Ctrl elsewhere), as the top bar's search now does.

- The console follows the computer's own contrast settings. With more contrast asked for, every look gets stronger words
  (7 to 1), chart colours and lines round cards and boxes. In high contrast (Windows contrast themes) the
  page takes the person's own colours: status dots, meters, bars and chart lines, which all vanished before, are kept,
  what is picked has a thick edge, and the box in use is no longer lost among boxes that all looked in use.

- Setup no longer gets stuck when an AWS sign-in runs out, or a tool restarts, between "Connect AWS" and its changes: the
  page says so and takes you back to connect again, and then on from where you were. A tool that is connected to AWS
  already is not asked to connect again.

### Changed

- **Settings, "Disconnect from AWS" is now "AWS connection"**, at the same address: a row for each tool that connects to AWS, with its
  account and region, a button to its settings, and its own Disconnect or Connect. Each tool's settings page shows the same.
  Disconnecting one tool never touches another, and the stack still in AWS is remembered for each tool.
- **A tool can be turned off for now**, beside Disconnect: it stops using AWS, this computer keeps its key, and "Connect again" is one button with
  the same stack. The list, the tool's settings, the menu and Home say "Off for now". When AWS no longer accepts the kept key, the page says so and
  gives three ways on. Shown only for a tool that can do it, so S3, EC2 and Redshift need their own update.
- **Connect AWS, uploading the setup file: "Go to AWS" is in step 1.** On "Next stop: AWS", the button now stands in
  step 1, "Create stack", of "On AWS, page by page", the first thing under the step's title, and no longer at the foot of
  the page. It does what it did: AWS's Create stack page in a new tab, with the stack's name filled in. Until the file is
  downloaded it is held, and "Download the file first." stands beside it. Under it: "If AWS asks you to sign in first, or
  you land on another page, sign in and press this button again. Or search for CloudFormation at the top of AWS, open it,
  and choose Create stack, With new resources (standard)." "Open AWS in this window instead" moved with it, and a refusal
  of the button is said there too. The foot of the page keeps Back. The filled-in link's page is as it was.
- **Connect AWS says the role can see the names of roles, users and private networks**: "What it can do" has one row, "See the names of your roles, users and private networks (VPCs)", with why and "It
  can’t change them"; "The exact rules" names the three (iam:ListRoles, iam:ListUsers, ec2:DescribeVpcs) and says that AWS's
  lists hold some basic details of each, and that Tidewater uses only the names and ids, keeps them in memory only and can't
  change anything with them. "What it can’t do" no longer says "no users": it says the role sees the names of roles and users and can’t change them.
  The text for an assistant ("Explain with AI") says the same. Words only; the role and the setup file are unchanged.
- An agent's page shows the "How it works" tab and its button only when the tool sends steps for that agent. Before, an
  agent without steps had a tab that said only that the tool "has not described how this agent works". Nothing else on the
  page moves. The sample tools' own agent sends its steps. For tool makers: send `how.steps` on the
  agent's page to get the tab (`docs/console-plugins.md`, "Home and agent pages").

- The setup pages, the install's own words and the guides are plainer where a first reader stopped (docs/first-run.md): where a browser shows the
  certificate's fingerprint, that the name is the one you sign in with each time, how to add the authenticator app on a phone and
  on a computer and where to turn it on later, and where to read your AWS region. The help under the AWS fields is shown whole, not cut with "more".

- The console is version 0.3.0.

- A console installed with apt says how to add a tool with apt's one command (`sudo apt install tidewater-s3`) and shows the
  version apt has. The steps for a copy of the source stay for a console run from source.

- No label at the top of every page unless one is set. It read "lab" on every new install. To have one, set
  `environment` in `settings.toml` or `TIDEWATER_CONSOLE_ENVIRONMENT`.

- The setup page and the guides say where the setup code is: near the end of what apt printed, as Ubuntu prints a few
  lines after it.

- For contributors: a push or pull request that changes only the notes about the work starts no CI run. Any other file in it,
  the guides too, runs every check as before.

### Fixed

- **Connect AWS: a failed connection test says what failed.** Every failed test was shown as "This computer couldn’t sign in", also when
  the role could open a file, when AWS refused the list of buckets, or when AWS could not be reached. The page now shows the tool's own
  reason. Setup still stops until the test passes.
- **A lost password has a way back in on the page.** `sudo tidewater-console setup-code` prints the address of the page that takes
  the recovery code, and the sign-in page, also when it is locked, names the command and links to that page. A locked setup code
  says what to do next, and opening its address again no longer shows an error.
- **Setup left half-way can be found again.** Home, Needs you and the page headers say that setup is not finished and lead to it.
- **Coming back from AWS says what happened.** If you had to sign in first, or the link came from an earlier setup file, the page
  says why the value is missing and what to press.
- **Settings, Updates** says what Ubuntu 26.04 prints when nothing is newer, and no longer says the computer has not looked for new
  versions when it only keeps no record of it.
- **Connect AWS**: the help for each way of giving AWS the setup file uses that way's own button names.
- **A change refused after its plan shows the reason where you are looking.** After a long plan the reason was at the top of the
  card, out of sight. It is now brought into sight with the keyboard on it, and the line "Something above needs a look." stands
  beside the button, as on a form.
- **An old refusal no longer stands above "Done".** When a refused change is pressed again, the earlier reason goes at once.
- **A refused form shows its refusal where you are looking.** On a long form the reason was written further up, out of sight,
  so pressing the button seemed to do nothing. Now the first field that needs a change, or the message at the top when no
  field is named, is brought into sight with the keyboard on it, and a line beside the button says "Something above needs a
  look." A screen reader says it too. This goes for every tool's form and for a tool's settings.

- **A console installed with apt no longer asks the internet for the list of tools.** It asked an address once a day that
  did not answer. The list under "Tools you can add" now comes with the package, and apt brings it up to date with the
  console. A console run from a copy of the source fetches the published list as before.

- **Settings > Naming listed Redshift schemas on a console with only the S3 tool.** The page now lists a
  service only when its tool is plugged into this console. A pattern saved earlier for a service that is not listed
  stays in the naming file, untouched by a save, and its row comes back when that tool is plugged in. With no tool
  plugged in the card says there is no pattern to show. Sample mode is as before.

- **The S3 tool's Connect AWS step was refused** (an unknown step kind), so a fresh install's first run said
  setup was finished. The console now takes the step kind `aws-connect`.

- **The console no longer climbs to a quarter of a gigabyte when left running.** Each call to a tool read the machine's whole
  list of network connections into memory; it now keeps only the lines it needs. Over 60,000 requests it settles at about
  110 MB (it reached 250 MB before).
- No refused form of setup and sign-in loses what was typed. The name also stays when setup asks for the code again; the AWS address and
  region, and a tool's own setup questions, stay when an answer is refused. New digits sent too soon after wrong ones no longer send you
  back to the password. What is wrong is said at its box, with the cursor in it. Passwords and digits are never sent back.

- The authenticator's key on the setup page is copied without the spaces between its groups.

- The tools list on Home and Services shows the version a plugged-in tool reports itself, and an older published list no longer
  hides a newer version this console knows. Tidewater for Amazon S3 is 0.8.0, no longer "0.5.0 preview".

- Home with no buckets yet says "Nothing to check yet". It said "0 of 7 passing, 7 need a look" and "All healthy" at once. A check
  that had nothing to look at now counts neither as passing nor as needing a look.
### Security

- Many large or slow requests at the same time can no longer use up the console's memory or connections. It holds at most 100 requests
  (20 with a body) and 200 connections at once; one more is told "The console is busy. Try again in a minute." at once, and nothing of it
  is kept. A connection that sends nothing, or a body that trickles in, is given up on (20 and 60 seconds).
- A style someone gets written into a page no longer applies, as a script already did not run: the console's pages take styles from its own
  files only. Nothing looks different.
- A tab meant for some roles only could be opened by anyone signed in who typed its address, when the tool wrote that
  address with an escape in it (`%C3%A9`, `%61`). The menu hid it; the address did not. Now both are refused.
- A tool's page could name a form address that the browser read as another tool's address; what came back was drawn
  as the first tool's form. Such addresses are no longer asked for.
- Odd parts of an address typed in the browser (`.`, a line end, a backslash) are no longer passed on to a tool, and a
  chat tab whose address has a query sends to its send address, not to the page itself.

### Changed

- A tool that is down when the console restarts keeps its menu entry, shown as "Not answering", with its pages saying it did not answer.
  Before, it left the menu until it answered again, and its pages read "not plugged in". The console now keeps what each tool last said about
  itself in a folder of its own (`TIDEWATER_CONSOLE_MANIFESTS_DIR`). In a container, that folder must be mounted to outlast a new container.

- When a tool fails with an error of its own while making a change, taking a chat message or taking an answer, the console no longer says "try again in
  a minute": the tool may have made part of it. It says "The change may still go through: look again before you redo it" (or the same for a
  message or an answer), as it does when the tool is too slow.

- A console left running for days keeps what it remembers small. It remembers at most 2,000 sign-ins at once (the oldest is signed out past that)
  and the 20 newest finished installs; the sample tool's chat keeps its last 200 lines. Each of these grew before for as long as requests came.
  `scripts/long-run.py` sends a sample console 100,000 mixed requests and says whether memory, open files, threads, temporary files or the log grew.

- Typing in the search box of a long list is quicker: a letter no longer draws again every row that stays on the screen.

- For contributors: the full checks on GitHub run before a release, every Monday and by hand. A save to main or a pull request starts
  no run.

### Fixed

- On a tool's line chart, the thin line that shows which time is pointed at was too pale to see (about 1.5 to 1). It is now drawn as in Charts
  over time, 3 to 1 or more in every look.
- A tool's card on Home, Peek and the charts over time say when they leave out parts they cannot draw, as a tool's own page does
  ("2 parts of this card can’t be shown. An update may help ..."). Before, a card, a line of a run or a chart from a tool made
  for a newer or an older console vanished there without a word, and a card or a charts page with nothing left read as "no numbers yet".

- Search (Ctrl K): Enter pressed in the first moment of a page load, before the tools were read, said "Nothing matches" and did nothing. The box
  now says it is still reading and opens what the words find once it is read. Typing on, or Esc, takes the Enter back.

- An update asked for in the very moment a tool's install or unplug began could start beside it, and so could one asked for while a second
  step of the same tool was waiting. The install helper now shuts the two against each other without a gap.

- A question in Needs you that changed while it was open (the same question from the tool, now asking something else) could be
  answered as the old one. The answer is now held back, the card shows the question as it is now, with the suggested choice
  marked again, and asks for a second Answer.

- An update whose clean-up afterwards could not remove an older file (an image file, a set file or a settings backup it may not
  delete) was reported as failed, on the Updates page and by `tidewater-console update --apply`, though the console and the tools were
  healthy on the new set. It now says the update went through and names what could not be removed; the rest is still cleaned up, and
  the next update tries again.

- Every answer of the console now tells the browser how to keep it safe. A script that someone gets into a page does not run (a content security
  rule: scripts come from the console's own files only), and nothing signed-in is kept by the browser after Sign out or on a shared computer. Before,
  there was no such rule for scripts, and pages and answers had no rule for keeping. No framing by other sites, no guessing of a file's kind and
  no passing on of the console's addresses were there already; they now come from one place that no answer can miss. For contributors: a script
  written into a tag (`onclick=`) no longer runs; see "What every answer tells the browser" in `docs/sign-in.md`.

- After an update, when a kept release set's file cannot be read, the clean-up no longer removes that set's image files: it removes none until the
  file can be read. The log now says when the published tools list could not be kept on disk, when one tool's answer broke the console's own reading
  of it, and when a signing key of the identity provider could not be read; each was silent before.

- Security fix: the console's and the install helper's logs hold no session cookie, token, key, password or sign-in code, also with
  logging turned up to its lowest level. Turned up that far, the web server wrote every request whole (the session cookie, every header, the
  search part); those lines are no longer written. A secret typed as part of an address, a stack trace from another part and a failed look
  at the install helper no longer put one in the log either. A tool's, a proxy's or the sign-in service's error words that say back what
  they were sent show "[hidden]" in place of the secret.

- Tools with odd names, titles and versions show and sort right. Two tools that write one menu heading differently ("AWS" and "aws", or an
  accent written apart) stand under one heading. A page whose title is empty or cannot be seen goes by its tab's name, its list and
  search box too. On a small phone, very wide names no longer run out of Services, the tabs under Settings or an agent's page. A
  registration file whose name cannot be seen, or turns the text around, has a readable row on Services. A name with more than
  six accents on one letter is refused, as it was drawn over the lines around it; so is a name or version on the list of tools that nobody can read.

- On a phone, Home no longer scrolls sideways when a tool's version is very long: the version beside the tool's name wraps, as on Services.

- When the console stops or the network drops while a page is open, one line at the top says so, also over an open form, within about 20 seconds, or
  at once after a press or when the browser loses its network. The page and everything typed stay, and it goes on by itself when the
  network is back. After a restart of the console, which ends every sign-in, the page says so and goes on after "Sign in again". Reload no longer swaps the
  page for the browser's own error page while the console is away, and a page opened just then opens once the console is back; it
  used to stay on "This page could not be loaded".

- A tool made for a newer or an older console says which, and what to do: update the console, or update the tool. One that does not say which console
  it is for is told apart from both. Services and the tool's own page show its name and version, where they had only an id and
  "Refused ... contract must be 'v1'"; those words are now under Details. Every other tool works as before.

- Two people, or two browser tabs, changing the same thing at once: the second is told and sees what is there now. A tool that keeps no track of
  who saved last could have its settings saved over from another computer without a word; the console now looks first and refuses. When a
  plan no longer holds because someone else was faster, the old confirm goes away, the page behind is read again, and "Make a new plan" shows what
  would change from there. A change to a tool shows in the browser's other tabs at once. A refused update shows the set offered now.

- On a phone a big number's unit no longer breaks in the middle of a word ("c" on one line, "ubic metres" on the next): the line ends between the
  number and its unit. A search box's hint that is longer than the box ends in dots instead of half a word.

- Every page and pop-up can be used with the keyboard alone again. Once in a form's box with a list to search, neither Tab nor Shift+Tab got
  out of it, so the rest of the form could not be reached; in a pop-up, Tab from a chart that was being read went back to the top. In
  the search box the list of results is no longer a stop of its own. An Undo message stays while the keyboard or the mouse is on it, and gives the
  keyboard back once pressed. A pop-up whose text scrolls shows its whole focus ring.

- A damaged settings file no longer stops the console. When the file is empty, half written, has a value of the wrong type, a name that is no
  setting or a value the console cannot start with, the console starts on its last good settings, and one line in the log and on
  every page (console team only) names the file and the setting. With no earlier good settings it leaves out only what is wrong, or runs as a sample with
  nothing real in it, never as a sample with the real tools. The choices on Settings > Updates are kept the same way, so a check
  that was switched off stays off. Settings > Tags and Naming say when their file is empty or not text; the second was an error page.

- A tool that is slow, does not answer, or sends an answer that is broken or far too big: its page and its card on Home now also say what to
  try, under the reason. A broken answer reads "it sent an answer the console cannot read" instead of "it did not answer with JSON". When the
  answer to a change is broken or too big, the page says that the change may still go through, and reads the page behind it
  again; before, it looked as if nothing had happened. One endless text from a tool is cut with dots and the page says so: it could make Home hundreds of
  thousands of pixels tall or wide, with every other tool's card out of reach.

- A change is made once, also when the line is cut before its answer comes. A browser may then send the same change again by itself and tell
  nobody (Chromium did so up to six times), so one press on "Make these changes" could reach a tool more than once. The console now knows one
  press from the next and gives the repeat the first answer.

- A laptop that slept, or a tab left alone for hours, comes back plainly. The page reads everything again as soon as it wakes, also when it was
  in view all along (some pages kept yesterday's answer), and until then the pill by the title says "As of Dec 21 23:05" instead of "Live". What was
  loading or saving when it slept no longer hangs: a read is asked again at once, and a change gets 30 seconds before the page says
  that it is not known, instead of "Saving…" for up to eleven minutes. A network that needs a few seconds to come back is not shown as a failure.

- Numbers from a tool are written the same way on every card, list and chart, whatever they are. Board cards showed them raw
  ("0.30000000000000004", "1e+300"); a long one was broken in two or ran out of its card. What is no number at all ("NaN", nothing, a list) is a
  dash with "No value yet" or "No reading" and draws no bar; the card used to vanish and the page blamed a console too old to draw it, or it
  said "NaN". A status bar of only zeros names its parts. Charts of the very smallest and very largest numbers no longer look flat.

- `tidewater-console address` works without sudo, as the guide said. It shows the address and the certificate's fingerprint,
  nothing private; the setup code and the certificate's key stay readable by the console's own user and root only.
- Twenty tools plugged in at once fit and stay fast. Tools that are slow or have stopped no longer hold up the others: with eight that never
  answered, Home, its questions and the next page opened all waited until those were given up. The menu keeps the page's own entry
  in sight, and More on a phone has the menu's headings. Home's Health checks and Last 24 hours show twelve rows and a button for the rest; a check
  that needs a look is always shown. Search shows fewer rows of each list when many lists hold the words, with a way to all of them, and
  a tool's long name no longer hides what a line is.

- `tidewater-console address` works without sudo, as the guide said. It shows the address and the certificate's fingerprint,
  nothing private; the setup code and the certificate's key stay readable by the console's own user and root only.

- The last cards and lists that stood empty without a word say why and what comes next, in light and dark. A number a tool does not
  know keeps its card, with a dash and "No value yet"; the card used to vanish and the page blamed a console too old to draw it.
  So do the big and small numbers on Home. A tool's settings with nothing to set, a day with nothing busy, an
  agent that never ran, Updates with nothing to offer and About with no release set say so and what to do. Installing with an AWS sign-in that
  has no account or no role says who to ask, instead of showing empty boxes. A plan that lists nothing is no longer called "the exact changes".

- Very long names, ids and paths fit in the places that still ran wide, in every look, from a 320 px phone up. A tool's or tab's
  40-letter name with no spaces, or a long word in a button, status, tag, chart legend, option or at a row's end, pushed the
  whole page sideways or was cut with no dots; it now wraps inside its box. In search, a tool's long name no longer hides the names of its
  pages. A short status is never broken inside a word in a crowded table. At window widths in between, a long number on Home no longer runs over the
  next tile, and one on a board is no longer broken in two.

- Try again, on every page and card, asks once however often it is pressed, also when the page is asking by itself just then.
  The keyboard stays on the button while it asks, and goes on from the page, card or search box once that is there; it used to lose
  its place. When it fails again it says so ("Asked again. That did not work either."); before, the same reason stood there
  as if nothing had happened.

- The keyboard's focus ring is whole on every control, in every look. A side of it was cut off on the rows of a list, on the agents on
  Services, on the phone's tab bar and on a timeline bar that had just begun; the foot of a chat's message box stayed under
  the phone's tab bar; in high contrast, choices drawn as buttons showed no ring at all.

- Search and filters on a list always say what the list was narrowed by, and find what people type. A short list opened from
  Ctrl K or a link was narrowed with no box to show it or clear it. Curly quotes and long dashes from a phone's keyboard, ø, ł,
  æ and a few more letters, and marks nobody sees no longer hide a row; a form's list to search finds names without their
  accents too. Several picks are named (three, then "or 2 more"), very long words are cut in the sentence, and a pick no row
  holds any more can be taken off. A filter with hundreds of values shows the first 100 and says how many more there are.
  A pick that would make the page's address too long to open again is not taken, and says so.

- Words can be read in every state, in every look. A button that is switched off was faded to as little as 1.5 to 1; it is
  now grey with words at 4.5 to 1 or more, and so are switched-off boxes and choices. So are main buttons and amber or
  blue words under the pointer, a hidden card's row in Customize, and the first figure on a stacked chart, which stood on the
  chart's own colours.

- Every card says when it is loading, when its answer is slow, and why it could not be read, with a Try again of its own: Home's
  Now, Needs you and tools' numbers, the list of tools you can add, the agents on Services, charts over time, the search box,
  the Install card and the sample people. Before, some went back to "Loading" each time they asked again, the list of
  tools was simply missing until it came, Now said "0 plugged in" when the tool list had not been read, its dot was green before anything
  was known, and an Install check that failed could only be closed. Updates says when it cannot tell whether an update is under way.

- Keyboard shortcuts wait while someone types. Ctrl K and ⌘ K opened search over a half-filled box, and on a Mac took the
  key that deletes to the end of a line. A held key, a key pressed with others (Ctrl /) and a half-made Japanese or
  Chinese letter no longer set one off; Ctrl K works on Greek and Russian keyboards; Alt ← and ⌘ ← on a chart or a row of
  choices go Back again.

- Every form says what is wrong next to the field, keeps what was typed and sends once. Two quick presses could send a
  change twice. After a refusal the keyboard goes to the first field that is wrong, and its reason goes once that field is
  changed. A tool's refusal of a box to tick is shown, where it was dropped; a value with no key beside it and a tag rule
  with no key are asked about before anything is sent; a chat box that is full says so.

- Back, Forward and a reload bring a page back as it was left: the place on it, the range or switch picked on a chart
  card, and how much of a long list "Show more" had opened. A page opened from the menu starts at its top with the tool's
  own picks. A slow page returns to its place once it is long enough, unless you scroll, press or type first. "Show
  more" is no longer undone by opening a row's link, and an agent page's tab pressed twice no longer takes two Backs.

- When the network drops in the middle of a save, the console says what is known and trying again works. A tag rule,
  naming pattern or tool setting that was saved but whose answer was lost is found and said as saved; before, Save
  again blamed another tab, and a new tag rule was refused as "there twice". The reason stays on the card, with what
  was typed, where it went away after 4 seconds. An update or an install that did start is shown, one dropped check
  no longer stops the Install card for good, and a failed Sign out says you may still be signed in. The sign-in
  prompt says when the console is out of reach.

- Text pasted or dropped into any box is tidied first. Spaces at its ends are left out; in a one-line box line breaks and
  tabs become spaces; characters nobody can see (zero-width spaces, marks that turn text around) are left out; the console
  says so when it joined lines or left characters out. A row copied from a spreadsheet into a list becomes one item per
  line, and a name pasted to confirm a removal may carry a stray space. A tag or naming rule with a character that does not
  fit is refused with that character named, such as “–” (en dash).

- In every look, the greys for "everything else" in charts, pale bars such as last year's, and warning lines stand out from
  their card at least 3 to 1, and a bar of the 24-hour timeline or a picked chart range shows clearly when the keyboard is on it.

- Every chart draws no data, one reading, gaps, a huge spike and values below 0 as they are, or says in plain words why
  it cannot. A reading alone between gaps was invisible; time charts and cards' trend lines ran straight across a gap;
  a time chart with only gaps was blank, and its bars said 0; a short spike in a long list could be left out;
  columns below 0 were not drawn and stacked bars below 0 covered the others; scale numbers of tiny readings all
  read "0.0" and large ones were cut. Pointing at a day now shows that day's reading as the big number, where it kept
  the latest under the other day's date.

- A table selected and copied into a spreadsheet arrives as it reads: headings included, each cell in its own row and
  column (line breaks, tabs, quotes and commas too), other scripts kept, and without the words of the rows' buttons.
  Text a spreadsheet would run as a formula, such as `=HYPERLINK(...)`, gets an apostrophe in front and stays text; text
  copied from inside one cell is still copied exactly.

- On a phone and a tablet every button, menu entry, table action and box to tick is at least 44 by 44 px to a finger,
  and nothing needs a mouse over it: the button that hides an agent from the menu is always in sight on a touch
  screen, a tap near a thin bar of the 24-hour timeline reads it, and Customize Home shows its cards' whole names on
  a phone.

- A link to something that is not there says so and offers a way back. A link to a bucket, lamp or other record that is
  no longer in its list used to show the list and say nothing; a record removed meanwhile, and the settings of a tool
  that is not installed, read as failures with only "Try again". "Not here" pages now link the tool, the tools list and
  Home.

- A number typed into a tool's form or settings is sent as the person meant it, whatever their browser's language:
  "1,5" typed with a decimal comma was sent as 15 and "12abc" as 12, and digits of other scripts were dropped. A
  decimal comma, thousands marks that can mean one thing only ("1.234,5", "1 000") and Arabic or Devanagari digits
  are read as the number they are; "1,500" or "1.500", which one language reads as fifteen hundred and another as one
  and a half, is asked again with what to write for each; anything else says "Enter a number." and nothing is sent.
  In a table, "12,5 GB" is no longer sorted as 125 GB.

## 0.2.0 (2026-12-21)

### Breaking

- A script of your own that changes something through the console must now send an `Origin` header with the
  console's address. A change that does not say which of the console's pages it came from is refused, and a form on
  another site that posts to the console lands on a plain page, "Nothing was changed".

- For tool makers: a time a tool sends without a zone is now read as UTC, not as the viewer's local time. Send times
  with their offset (or `Z`) to have them shown as meant.

### Added

- Update and go back: `tidewater-console update` shows what changes, then with `--apply` checks every image, backs
  up your settings, moves the tools and the console to the new release set and checks their health, going back by
  itself if one fails; `tidewater-console rollback` returns to the set before. Release sets are tested in full
  before they are published. See [Upgrading](README.md#upgrading) and
  [release sets](releases/sets/README.md).

- Update available: once a day the console reads the published list of release sets, and when a newer one is out on
  your channel the Now box says so. Settings > Updates shows what changes in each part, marks security fixes and gives
  the command; choose Stable or Edge there, or switch the check off. With the install helper running, the Update
  button shows the plan and updates after you say yes. Nothing updates by itself and nothing about you is sent. See
  [Settings > Updates](docs/settings.md#settings--updates).

- Debian packages for `amd64` and `arm64` and a signed apt repository with Stable and Edge (built, not yet
  published): the console runs with its own Python as a system service, and the `tidewater` package installs and
  upgrades a whole tested set. On such an install Settings > Updates shows the apt command instead of the Update
  button. See [the Debian package](docs/apt.md) and [the apt repository](docs/apt-repository.md).

- The Install button: a tool from the tools list is fetched at its listed checksum and run in its own container, with
  its own plan, Apply and Unplug. AWS sign-in is by device code for one install and is kept in memory only. See
  the Install button.

- Sign-in through Microsoft Entra ID (OpenID Connect), beside IAM Identity Center. See [sign-in](docs/sign-in.md).

- Settings can come from a TOML file named by `TIDEWATER_CONSOLE_SETTINGS_FILE`; a variable that is set wins.

- Settings pages: Tags and Naming hold the tag rules and naming patterns every Tidewater tool reads (for the console
  team); each tool can have its own settings page; Appearance offers Auto, Light, Dark and Tablet dark, kept in this
  browser.

- The search box (Ctrl K) finds pages, then what a tool lets you do (type "new bucket" and press Enter to open its
  form), then rows such as buckets and schemas.

- Home can be arranged: Customize Home sets the cards' order and size, hides them and picks the lead card. A 24-hour
  timeline joins every tool's activity, and every agent has a page with its summary, how it works, its activity and a
  peek at a running run. The menu groups tools and agents under headings.

- Health cards and charts over time: a big number with its trend and warning level opens one chart per measure, from
  one hour to 90 days, with a shared cursor, drag to zoom, gaps shown and events marked.

- Tablet view: a Work queue page has "Open as tablet", full screen with a big clock and larger type, read again every
  30 seconds.

- Every table (Tags, Naming, a tool's settings) sorts from its column headers; the sort is kept in this browser.

- Two tabs open at once stay in step: signing out, settings saves, the look, hidden agents, Home's layout and table
  sorts reach the other tab at once, and an edit made stale by the other tab is refused plainly, keeping what was typed.

- Every page prints cleanly from the browser's own Print, in the light look, with the open pop-up card if there is one.

- For tool makers, new parts of the page contract: search and filters on lists, form layout hints (sections, More
  options, widths, a name preview, answers that depend on another), key and value rows, searchable choices, links and
  copy boxes, a chat page, work queue parts, more board kinds, busy rows and buttons, a tool's own empty-page words,
  cards above lists, a tool's settings, and menu groups. `scripts/tool-look.sh` opens every page of a tool's sample in
  light, dark and phone and flags what could not be drawn. See [the plug-in contract](docs/console-plugins.md).

- About shows the selected release set and each part's version. [SECURITY.md](SECURITY.md) says how to report a
  security problem privately.

### Fixed

- Very long names, ids and messages (a digest with nowhere to break, a message of several hundred letters) wrap
  inside their card, table, pop-up or note on a phone and a computer instead of running out of it: a refusal, a
  question on Home, recent activity, the board's panels, the "Type ... to confirm" line and the Tags and Naming tables
  on a computer no longer push the page sideways. Words that are trimmed with dots (menu entries, search results,
  pop-up titles, Customize Home) show their whole text when the pointer is over them.

- With the browser's storage off (private mode, site data blocked), full, or cleared while the console is open, the
  look, Home's layout, hidden agents and table sorts still work for the visit and a reload shows the plain defaults: a
  choice the browser could not save no longer leaves an older one to come back, two Home changes in a row with full
  storage are both kept, and Settings > Appearance and Customize Home say when choices are not being kept.

- Times: every time is in your own zone in one format (`Dec 17 09:05`, 24-hour clock), with your zone and UTC on
  hover, and stays right on the days the clocks change and in zones that are not a whole hour off. A chart's days
  read one day early west of Greenwich; "4m ago" now keeps counting.

- A tool that is slow, stopped, crashing or answering garbage no longer touches the rest of the console: its card says
  it is slow, then why, with Try again, and comes back by itself. A hung tool held up every page; one odd answer could
  break Home, the agent rows or every tool's agents for everyone; a page of tens of thousands of parts crashed the
  browser tab (it is now cut, and says so).

- The console starts at once while its tools are still starting, showing them as Starting instead of "it may have been
  removed", and notices a tool that restarts within seconds.

- A tool made for a newer or older console stays usable: the console says plainly what it cannot show instead of
  dropping the tool from the menu or leaving parts out without a word.

- On a slow or dropping connection every page says it is loading, then that the line is slow, then why. A blank screen
  while the console loaded, a Save that hung offline and was sent later by itself, and Home saying "All clear" before it
  had read anything are gone. A change whose answer was lost says it may have gone through.

- When a sign-in ends while you work, the page stays and asks once for a new sign-in in a new tab; a half-filled form,
  plan or chat message is no longer lost.

- Back, Forward and reload keep every page's filters and forms and never send a change twice; a reload asks first
  while something is typed.

- Very large addresses, pastes and uploads are refused in plain words and never hold the console up: an address may
  be 8,000 characters, one paste 100,000, a search 200, and one change stays at 1 MB.

- A tool's error words and bare codes sit under a folded Details behind a plain sentence; a tool's redirect no longer
  counts as success.

- Keyboard: focus is always in sight and never under a bar, the skip link goes straight to the page, and arrow keys
  read the charts. Every pop-up and confirm dialog takes focus, keeps Tab inside, closes on Escape, gives focus back
  and has a name a screen reader can read.

- Phones and tablets: nothing scrolls sideways but a command to copy, tables fold to cards, page tabs wrap, long names
  and numbers fit, and with more than six menu entries the bottom bar keeps five and More opens the rest.

- When your system asks for less motion, nothing in the console moves and nothing needs motion to be understood: a
  busy wheel becomes a still hourglass beside its words, tiles no longer lift under the pointer, the Live dot and a
  running agent's dot no longer pulse, and toasts appear in full at once.

- Every page works at 200% browser zoom and with the browser's own large text.

- A page or card with no data says why and what to do next instead of showing a blank box.

- Copy buttons copy the exact text and say Copied, also on a plain http address; when the browser allows no copy, the
  text is selected and a line says what to press.

- Ctrl K opens what was typed even when Enter comes fast.

## 0.1.0 (2026-12-15)

First version in its own repository, moved out of Tidewater (no history kept):

- The look, the menu (six entries, agent rows, Other screens), the phone tab bar, the side panel, the command menu.
- Home: one Needs you feed from every tool, and the Now box for the console team.
- The plug-in loader (contract v1): registration by file, manifest checks, the signed person header, the four page
  kinds, plan, confirm, apply, and the `before_apply` seam (name and shape only).
- Sign-in through a SAML identity provider (IAM Identity Center); groups to roles by setting; signed-cookie sessions.
- Sample mode: made-up people and a stand-in tool ("Lamps"), no cloud.
- A test that fails when the console's code names a feature it leaves out on purpose.
